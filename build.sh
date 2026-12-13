#!/bin/sh
# Assembles public/index.html from src/ (single self-contained file).
cd "$(dirname "$0")"
{ cat src/head.html; cat src/body.html; printf '<script>\n{\n'; cat src/data.js; cat src/app.js; printf '}\n</script>\n</body>\n</html>\n'; } > public/index.html
echo "built public/index.html ($(wc -c < public/index.html) bytes)"
