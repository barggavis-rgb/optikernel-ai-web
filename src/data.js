const SAMPLES = [
{
"id": "custom_gelu",
"name": "custom_gelu",
"backend": "numba",
"blurb": "Elementwise GELU with five temporaries",
"code": "import torch\n\ndef custom_gelu(x):\n    # tanh-approximate GELU written as eager ops:\n    # every line below allocates a full-size temporary tensor\n    cube = x * x * x\n    inner = 0.7978845608 * (x + 0.044715 * cube)\n    return 0.5 * x * (1.0 + torch.tanh(inner))\n",
"inputs": [
{
"shape": [
2048,
1024
],
"dtype": "float32"
}
],
"analysis": {
"op_name": "custom_gelu",
"summary": "Elementwise tanh-GELU on a 2048x1024 float32 tensor. Eager mode runs 7 separate passes over 8 MB and allocates 5 full-size temporaries.",
"bottlenecks": [
"5 temporary tensors (x*x*x, inner, tanh, 1+tanh, product): ~40 MB extra memory traffic",
"7 passes over the data instead of 1; each op is memory-bound",
"single-threaded reference path; no SIMD fusion across ops"
],
"strategy": "Fuse the whole expression into one parallel prange loop: read x once, write the output once, keep intermediates in registers.",
"est_speedup": 2.5
},
"attempts": [
{
"kernel": "import numpy as np\nimport torch\nfrom numba import njit, prange\n\n@njit(parallel=True, fastmath=True, cache=True)\ndef _gelu(flat, out):\n    for i in prange(flat.size):\n        v = flat[i]\n        out[i] = 0.5 * v * (1.0 + torch.tanh(0.7978845608 * (v + 0.044715 * v ** 3)))\n\ndef custom_gelu_kernel(x):\n    flat = x.reshape(-1)\n    out = np.empty_like(flat)\n    _gelu(flat, out)\n    return out.reshape(x.shape)\n",
"entry": "custom_gelu_kernel",
"notes": [
"Fused all ops into one prange loop",
"fastmath=True for faster tanh"
],
"result": {
"ok": false,
"stage": "run",
"error": "numba.core.errors.TypingError: Failed in nopython mode pipeline (step: nopython frontend)\nUnknown attribute 'tanh' of type Module(<module 'torch'>)\n\nFile \"kernel_op.py\", line 9:\ndef _gelu(flat, out):\n    <source elided>\n        v = flat[i]\n        out[i] = 0.5 * v * (1.0 + torch.tanh(0.7978845608 * (v + 0.044715 * v ** 3)))\n        ^"
}
},
{
"kernel": "import numpy as np\nfrom numba import njit, prange\n\n@njit(parallel=True, fastmath=False, cache=True)\ndef _gelu(flat, out):\n    for i in prange(flat.size):\n        v = flat[i]\n        z = 0.7978845608 * (v + 0.044715 * v * v * v)\n        # tanh(z) = 1 - 2 / (exp(2z) + 1): one exp, no libm tanh call\n        t = 1.0 - 2.0 / (np.exp(2.0 * z) + 1.0)\n        out[i] = 0.5 * v * (1.0 + t)\n\ndef custom_gelu_kernel(x):\n    flat = x.reshape(-1)\n    out = np.empty_like(flat)\n    _gelu(flat, out)\n    return out.reshape(x.shape)\n",
"entry": "custom_gelu_kernel",
"notes": [
"Removed torch call inside njit: numba can only call NumPy and math",
"Rewrote tanh(z) as 1 - 2/(exp(2z)+1): one exp per element",
"fastmath=False so the 1e-5 parity gate is respected"
],
"result": {
"ok": true,
"stage": "verified",
"parity": true,
"max_delta": 4.77e-07,
"baseline_ms": 12.217,
"kernel_ms": 5.987,
"speedup": 2.04,
"compile_ms": 561.2,
"reference_runtime": "numpy-shim",
"cases": [
{
"shape": [
2048,
1024
],
"max_delta": 4.77e-07,
"pass": true
},
{
"shape": [
27,
13
],
"max_delta": 2.38e-07,
"pass": true
}
]
}
}
],
"tokens": 3180
},
{
"id": "fused_layernorm",
"name": "fused_layernorm",
"backend": "numba",
"blurb": "LayerNorm with two reductions and four temporaries",
"code": "import torch\n\ndef fused_layernorm(x, weight, bias, eps: float = 1e-5):\n    # three reductions and four temporaries in eager mode\n    mean = x.mean(dim=-1, keepdim=True)\n    var = ((x - mean) ** 2).mean(dim=-1, keepdim=True)\n    y = (x - mean) / torch.sqrt(var + eps)\n    return y * weight + bias\n",
"inputs": [
{
"shape": [
4096,
768
],
"dtype": "float32"
},
{
"shape": [
768
],
"dtype": "float32"
},
{
"shape": [
768
],
"dtype": "float32"
}
],
"analysis": {
"op_name": "fused_layernorm",
"summary": "Row-wise LayerNorm over 4096 rows of 768 features. Two separate reductions plus four elementwise passes, each materializing a full tensor.",
"bottlenecks": [
"mean and variance computed in two separate passes over x",
"(x - mean) is computed twice and stored as a temporary",
"4 full-size temporaries: ~50 MB of avoidable memory traffic"
],
"strategy": "One prange over rows. Welford's algorithm gets mean and variance in a single sweep with float64 accumulators, then one sweep normalizes, scales and shifts.",
"est_speedup": 2.2
},
"attempts": [
{
"kernel": "import numpy as np\nfrom numba import njit, prange\n\n@njit(parallel=True, fastmath=False, cache=True)\ndef _layernorm_rows(x, w, b, eps, out):\n    rows, n = x.shape\n    for r in prange(rows):\n        # one sweep for mean and variance (Welford, float64 accumulators)\n        mean = 0.0\n        m2 = 0.0\n        for i in range(n):\n            v = x[r, i]\n            d = v - mean\n            mean += d / (i + 1)\n            m2 += d * (v - mean)\n        inv = 1.0 / np.sqrt(m2 / n + eps)\n        # one sweep to normalize, scale and shift\n        for i in range(n):\n            out[r, i] = (x[r, i] - mean) * inv * w[i] + b[i]\n\ndef fused_layernorm_kernel(x, weight, bias, eps=1e-5):\n    x2 = np.ascontiguousarray(x.reshape(-1, x.shape[-1]))\n    out = np.empty_like(x2)\n    _layernorm_rows(x2, weight, bias, eps, out)\n    return out.reshape(x.shape)\n",
"entry": "fused_layernorm_kernel",
"notes": [
"Welford single-sweep mean/variance in float64",
"Rows run in parallel with prange",
"Output written exactly once"
],
"result": {
"ok": true,
"stage": "verified",
"parity": true,
"max_delta": 1.91e-06,
"baseline_ms": 12.381,
"kernel_ms": 5.107,
"speedup": 2.42,
"compile_ms": 533.4,
"reference_runtime": "numpy-shim",
"cases": [
{
"shape": [
4096,
768
],
"max_delta": 1.91e-06,
"pass": true
},
{
"shape": [
53,
10
],
"max_delta": 2.38e-07,
"pass": true
}
]
}
}
],
"tokens": 2740
},
{
"id": "pairwise_l2",
"name": "pairwise_l2",
"backend": "numba",
"blurb": "Distance matrix that builds an N x M x D tensor",
"code": "import torch\n\ndef pairwise_l2(a, b):\n    # (N, D) x (M, D) -> (N, M); materializes an N x M x D temporary\n    diff = a[:, None, :] - b[None, :, :]\n    return torch.sqrt((diff * diff).sum(dim=-1))\n",
"inputs": [
{
"shape": [
512,
64
],
"dtype": "float32"
},
{
"shape": [
512,
64
],
"dtype": "float32"
}
],
"analysis": {
"op_name": "pairwise_l2",
"summary": "All-pairs Euclidean distance between 512 and 512 points of dimension 64. Broadcasting materializes a 512x512x64 difference tensor (64 MB) before reducing it.",
"bottlenecks": [
"64 MB N x M x D temporary just to hold differences",
"diff * diff allocates another 64 MB",
"reduction reads both temporaries back from memory"
],
"strategy": "Never build the 3D tensor. A prange over rows of a, accumulate squared differences in a register, write one float per output cell.",
"est_speedup": 6
},
"attempts": [
{
"kernel": "import numpy as np\nfrom numba import njit, prange\n\n@njit(parallel=True, fastmath=False, cache=True)\ndef _pairwise(a, b, out):\n    n, d = a.shape\n    m = b.shape[0]\n    for i in prange(n):\n        for j in range(m):\n            acc = 0.0\n            for k in range(d):\n                t = a[i, k] - b[j, k]\n                acc += t * t\n            out[i, j] = np.sqrt(acc)\n\ndef pairwise_l2_kernel(a, b):\n    a = np.ascontiguousarray(a)\n    b = np.ascontiguousarray(b)\n    out = np.empty((a.shape[0], b.shape[0]), dtype=a.dtype)\n    _pairwise(a, b, out)\n    return out\n",
"entry": "pairwise_l2_kernel",
"notes": [
"No 3D temporary: O(N*M) memory instead of O(N*M*D)",
"Accumulator stays in a register",
"Rows of a run in parallel"
],
"result": {
"ok": true,
"stage": "verified",
"parity": true,
"max_delta": 9.54e-07,
"baseline_ms": 26.703,
"kernel_ms": 2.163,
"speedup": 12.35,
"compile_ms": 445.4,
"reference_runtime": "numpy-shim",
"cases": [
{
"shape": [
512,
64
],
"max_delta": 9.54e-07,
"pass": true
},
{
"shape": [
7,
1
],
"max_delta": 0.0,
"pass": true
}
]
}
}
],
"tokens": 2410
},
{
"id": "rms_norm",
"name": "rms_norm",
"backend": "triton",
"blurb": "RMSNorm for LLM blocks, as a Triton GPU kernel",
"code": "import torch\n\ndef rms_norm(x, weight, eps: float = 1e-6):\n    # pow, mean, add, rsqrt, two muls: six kernel launches on GPU\n    rms = torch.rsqrt(x.pow(2).mean(dim=-1, keepdim=True) + eps)\n    return x * rms * weight\n",
"inputs": [
{
"shape": [
8192,
4096
],
"dtype": "float32"
},
{
"shape": [
4096
],
"dtype": "float32"
}
],
"analysis": {
"op_name": "rms_norm",
"summary": "RMSNorm over 4096 rows of 4096 features, as used in every LLaMA-style block. Eager PyTorch launches 6 kernels and round-trips HBM for each.",
"bottlenecks": [
"6 kernel launches per call (pow, mean, add, rsqrt, mul, mul)",
"each launch reads and writes the full 64 MB tensor from HBM",
"separate pow and mean passes double the reads"
],
"strategy": "One Triton program per row: load the row into SRAM once, reduce in fp32, scale by weight, store once.",
"est_speedup": 3.5
},
"attempts": [
{
"kernel": "import torch\nimport triton\nimport triton.language as tl\n\n@triton.jit\ndef _rms_norm_fwd(X, W, Y, stride, N, eps, BLOCK: tl.constexpr):\n    row = tl.program_id(0)\n    cols = tl.arange(0, BLOCK)\n    mask = cols < N\n    # one read of the row into SRAM, fp32 accumulation\n    x = tl.load(X + row * stride + cols, mask=mask, other=0.0).to(tl.float32)\n    ms = tl.sum(x * x, axis=0) / N\n    rstd = 1.0 / tl.sqrt(ms + eps)\n    w = tl.load(W + cols, mask=mask, other=0.0).to(tl.float32)\n    # one write back to HBM\n    tl.store(Y + row * stride + cols, (x * rstd * w).to(Y.dtype.element_ty), mask=mask)\n\ndef rms_norm_kernel(x, weight, eps=1e-6):\n    x2 = x.reshape(-1, x.shape[-1]).contiguous()\n    y = torch.empty_like(x2)\n    n_rows, N = x2.shape\n    BLOCK = triton.next_power_of_2(N)\n    _rms_norm_fwd[(n_rows,)](x2, weight, y, x2.stride(0), N, eps, BLOCK=BLOCK, num_warps=8)\n    return y.view_as(x)\n",
"entry": "rms_norm_kernel",
"notes": [
"One program per row; the row lives in SRAM",
"fp32 accumulation in registers",
"num_warps=8 for 4096-wide rows"
],
"result": {
"ok": true,
"stage": "verified",
"parity": true,
"sample": true,
"max_delta": 9.8e-06,
"baseline_ms": 1.84,
"kernel_ms": 0.52,
"speedup": 3.54,
"reference_runtime": "sample",
"cases": []
}
}
],
"tokens": 2960
}
];
