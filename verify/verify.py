"""OptiKernel AI sandbox verifier.

Reads a JSON job on stdin, runs the reference op and the synthesized kernel
on the same stress inputs, checks output parity (np.allclose, atol 1e-5 by
default) and profiles both. Prints one JSON line. Run with `python -I` in a
throwaway directory (server.js does this, with a timeout).

Job: {reference, ref_entry, kernel, entry, inputs:[{shape,dtype}], atol, rtol, repeats}
"""
import json, sys, time, math, types, traceback

def probe():
    info = {"ok": False}
    try:
        import numpy as np
        info["numpy"] = np.__version__
        import numba
        info["numba"] = numba.__version__
        info["ok"] = True
    except Exception as e:  # noqa
        info["reason"] = f"{type(e).__name__}: {e}"
    try:
        import torch
        info["torch"] = torch.__version__
    except Exception:
        info["torch"] = None
    info["cuda"] = False
    try:
        import torch, triton  # noqa
        info["cuda"] = bool(torch.cuda.is_available())
    except Exception:
        pass
    print(json.dumps(info))

def torch_shim(np):
    """Tiny NumPy stand-in for the parts of torch used by simple custom ops."""
    def ax(kw):
        d = kw.pop("dim", None)
        if d is not None: kw["axis"] = d
        if "keepdim" in kw: kw["keepdims"] = kw.pop("keepdim")
        return kw
    class T(np.ndarray):
        def sum(self, *a, **k): return np.sum(np.asarray(self), *a, **ax(k)).view(T)
        def mean(self, *a, **k): return np.mean(np.asarray(self), *a, **ax(k)).view(T)
        def var(self, *a, **k):
            k = ax(k); unb = k.pop("unbiased", True); k.pop("correction", None)
            return np.var(np.asarray(self), *a, ddof=1 if unb else 0, **k).view(T)
        def amax(self, *a, **k): return np.max(np.asarray(self), *a, **ax(k)).view(T)
        def pow(self, p): return np.power(self, p)
        def exp(self): return np.exp(self)
        def sqrt(self): return np.sqrt(self)
        def clamp(self, min=None, max=None): return np.clip(self, min, max)
        def unsqueeze(self, d): return np.expand_dims(self, d)
        def size(self, d=None): return self.shape if d is None else self.shape[d]
        def numpy(self): return np.asarray(self)
        def contiguous(self): return self
        def float(self): return self.astype(np.float32)
    w = lambda f: (lambda *a, **k: np.asarray(f(*a, **ax(k))).view(T))
    erf = np.vectorize(math.erf, otypes=[np.float64])
    m = types.ModuleType("torch")
    m.Tensor = T
    for n in ["tanh", "exp", "log", "sqrt", "abs", "sin", "cos", "maximum", "minimum", "where", "matmul", "sum", "mean", "clip", "square", "log1p", "expm1", "zeros_like", "ones_like", "empty_like"]:
        setattr(m, n, w(getattr(np, n)))
    m.clamp = w(lambda x, min=None, max=None: np.clip(x, min, max))
    m.rsqrt = w(lambda x: 1.0 / np.sqrt(x))
    m.sigmoid = w(lambda x: 1.0 / (1.0 + np.exp(-x)))
    m.relu = w(lambda x: np.maximum(x, 0))
    m.erf = w(lambda x: erf(x).astype(np.asarray(x).dtype))
    m.pow = w(np.power)
    def _amax(x, dim=None, keepdim=False): return np.max(x, axis=dim, keepdims=keepdim).view(T)
    m.amax = _amax
    def _softmax(x, dim=-1):
        e = np.exp(x - np.max(x, axis=dim, keepdims=True)); return (e / e.sum(axis=dim, keepdims=True)).view(T)
    m.softmax = _softmax
    m.cdist = w(lambda a, b, p=2.0: np.sqrt(((a[:, None, :] - b[None, :, :]) ** 2).sum(-1)))
    nn = types.ModuleType("torch.nn"); F = types.ModuleType("torch.nn.functional")
    F.gelu = w(lambda x, approximate="none": 0.5 * x * (1 + erf(x / math.sqrt(2)).astype(x.dtype)))
    F.softmax = _softmax; F.relu = m.relu; F.silu = w(lambda x: x / (1 + np.exp(-x)))
    nn.functional = F; m.nn = nn
    m.float32 = np.float32; m.float64 = np.float64
    return m

def main():
    import numpy as np
    job = json.load(sys.stdin)
    atol = float(job.get("atol", 1e-5)); rtol = float(job.get("rtol", 1e-5))
    repeats = int(job.get("repeats", 20))
    specs = job.get("inputs") or [{"shape": [1024, 1024], "dtype": "float32"}]
    out = {"ok": False, "atol": atol}

    # Reference: real torch if present, otherwise the NumPy shim.
    try:
        import torch  # noqa
        ref_runtime = "torch"
    except Exception:
        torch = torch_shim(np); sys.modules["torch"] = torch
        sys.modules["torch.nn"] = torch.nn; sys.modules["torch.nn.functional"] = torch.nn.functional
        ref_runtime = "numpy-shim"
    out["reference_runtime"] = ref_runtime

    # Load both as real modules from files in the (throwaway) working dir, so
    # numba's cache=True and tracebacks with line numbers work.
    import os, importlib.util
    def load(name, src):
        path = os.path.abspath(f"{name}.py")
        with open(path, "w") as f: f.write(src)
        spec = importlib.util.spec_from_file_location(name, path)
        mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
        return vars(mod)
    try:
        ref_fn = load("reference_op", job["reference"])[job["ref_entry"]]
    except Exception:
        out["stage"] = "reference"; out["error"] = traceback.format_exc(limit=3); print(json.dumps(out)); return
    try:
        ker_fn = load("kernel_op", job["kernel"])[job["entry"]]
    except Exception:
        out["stage"] = "compile"; out["error"] = traceback.format_exc(limit=3); print(json.dumps(out)); return

    def to_ref(a):
        if ref_runtime == "torch": return torch.from_numpy(a.copy())
        return a.copy().view(torch.Tensor)
    def from_ref(r):
        if ref_runtime == "torch": return r.detach().cpu().numpy()
        return np.asarray(r)

    rng = np.random.default_rng(0)
    def make(shape_scale=1.0):
        arrs = []
        for s in specs:
            shape = [max(1, int(round(d * shape_scale))) if shape_scale != 1.0 else d for d in s["shape"]]
            arrs.append(rng.standard_normal(shape).astype(s.get("dtype", "float32")))
        return arrs

    # Parity on the full shape plus an odd small shape (catches indexing bugs).
    max_delta = 0.0; cases = []
    try:
        t0 = time.perf_counter(); ker_fn(*make(0.013)); out["compile_ms"] = round((time.perf_counter() - t0) * 1e3, 1)
        for scale in (1.0, 0.013):
            xs = make(scale)
            ref = from_ref(ref_fn(*[to_ref(a) for a in xs]))
            got = np.asarray(ker_fn(*[a.copy() for a in xs]))
            if got.shape != ref.shape:
                raise ValueError(f"shape mismatch: kernel {got.shape} vs reference {ref.shape}")
            d = float(np.nanmax(np.abs(got.astype(np.float64) - ref.astype(np.float64)))) if ref.size else 0.0
            max_delta = max(max_delta, d)
            cases.append({"shape": list(xs[0].shape), "max_delta": d, "pass": bool(np.allclose(got, ref, atol=atol, rtol=rtol, equal_nan=True))})
    except Exception:
        out["stage"] = "run"; out["error"] = traceback.format_exc(limit=4); print(json.dumps(out)); return
    out["cases"] = cases; out["max_delta"] = max_delta
    out["parity"] = all(c["pass"] for c in cases)
    if not out["parity"]:
        out["stage"] = "parity"
        out["error"] = f"Parity failed: max |delta| = {max_delta:.3e} > atol {atol:g}"
        print(json.dumps(out)); return

    # Profile: best of N, baseline vs kernel, same inputs.
    xs = make(); xr = [to_ref(a) for a in xs]
    def best(f, args):
        ts = []
        for _ in range(repeats):
            t = time.perf_counter(); f(*args); ts.append(time.perf_counter() - t)
        return min(ts) * 1e3
    base_ms = best(ref_fn, xr); ker_ms = best(ker_fn, xs)
    out.update(ok=True, stage="verified", baseline_ms=round(base_ms, 3), kernel_ms=round(ker_ms, 3),
               speedup=round(base_ms / ker_ms, 2) if ker_ms > 0 else None)
    print(json.dumps(out))

if __name__ == "__main__":
    if "--probe" in sys.argv: probe()
    else: main()
