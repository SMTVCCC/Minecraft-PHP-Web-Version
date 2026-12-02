#!/usr/bin/env bash
# Download vanilla Minecraft 16x16 PNG textures from public GitHub repos.
# On any failure, fall back to procedural generation so the build never breaks.
# EULA NOTE: textures are for local/dev use only; do NOT republish to public CDNs.
set -uo pipefail
cd "$(dirname "$0")/.."
mkdir -p assets/textures/{vanilla,java,fallback}

# Manifest of textures to fetch. Each line: <URL> <DEST_DIR> <DEST_NAME>
MANIFEST="assets/textures/MANIFEST.txt"
[ -f "$MANIFEST" ] || cat > "$MANIFEST" <<'M'
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/stone.png vanilla/stone.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/grass_block_top.png vanilla/grass_top.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/grass_block_side.png vanilla/grass_side.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/dirt.png vanilla/dirt.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/sand.png vanilla/sand.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/wood.png vanilla/wood.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/wood_top.png vanilla/wood_top.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/leaves_oak.png vanilla/leaves.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/glass.png vanilla/glass.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/brick.png vanilla/brick.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/planks.png vanilla/planks.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/cobblestone.png vanilla/cobblestone.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/snow.png vanilla/snow.png
https://github.com/Mojang/bedrock-samples/raw/main/textures/blocks/bedrock.png vanilla/bedrock.png
M

ok=0; fail=0
while IFS=' ' read -r url dest; do
  [ -z "$url" ] && continue
  if curl -fsSL --retry 2 --max-time 20 "$url" -o "assets/textures/$dest" 2>/dev/null; then
    ok=$((ok+1))
  else
    fail=$((fail+1))
    echo "  [fetch] WARN: $url -> $dest failed"
  fi
done < "$MANIFEST"

echo "[fetch-assets] ok=$ok fail=$fail"

# Fallback: if no textures fetched, generate procedural ones
count=$(find assets/textures -name "*.png" 2>/dev/null | wc -l)
if [ "$count" -lt 5 ]; then
  echo "[fetch-assets] generating procedural fallback textures"
  node tools/fetch-assets.js --fallback
else
  echo "[fetch-assets] enough textures present, skipping fallback"
fi

# Build the atlas: pack all 16x16 PNGs into a single atlas.png
node tools/fetch-assets.js --atlas
