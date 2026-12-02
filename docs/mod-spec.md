# VoxelCraft Mod Spec (v1)

A mod is a single JSON manifest plus optional texture files. The browser
`ModLoader` validates the manifest, registers the new blocks/items/
entities/recipes with the `ModRegistry`, and re-meshes affected chunks.

## Manifest

```json
{
  "id": "com.example.mod",
  "name": "Example Mod",
  "version": "1.0.0",
  "minEngine": "1.0.0",
  "description": "Adds blocks, items, entities, recipes",
  "author": "you",
  "license": "MIT",

  "textures": {
    "baseDir": "textures"
  },

  "blocks": [
    {
      "id": "magic_glass",
      "name": "Magic Glass",
      "tex": "magic_glass",
      "texTop": null,
      "texBottom": null,
      "solid": false,
      "blocks": false,
      "trans": true,
      "light": 0.5,
      "hard": 0.3,
      "tool": null,
      "sound": "glass"
    }
  ],

  "items": [
    {
      "id": "magic_wand",
      "name": "Magic Wand",
      "tex": "magic_wand",
      "stackMax": 1,
      "use": { "type": "spell", "spell": "fireball" },
      "food": null
    }
  ],

  "entities": [
    {
      "id": "magic_bat",
      "name": "Magic Bat",
      "type": "mob",
      "model": { "scale": [0.4, 0.4, 0.8] },
      "ai": "wander",
      "drop": [{ "item": "magic_glass", "count": [0, 2] }]
    }
  ],

  "recipes": [
    {
      "id": "magic_glass_shapeless",
      "output": { "id": "magic_glass", "count": 2 },
      "input": [
        { "id": "glass", "count": 1 },
        { "id": "brick", "count": 1 }
      ]
    }
  ],

  "hooks": [
    {
      "name": "onBlockPlaced",
      "target": "magic_glass",
      "callback": "hooks.onGlassPlaced"
    }
  ]
}
```

## Validation

`ModRegistry.validate(manifest, engineVersion)` rejects:
- Missing `id`, `name`, or `version`
- `id` not matching `^[a-z0-9._-]+$`
- `minEngine` not satisfied by current engine version
- Block `id` colliding with a vanilla block name
- Recipe references an unknown block/item
- Missing texture files referenced by `tex`

## Hot-loading

`ModLoader.watch(url, { intervalMs = 30_000 })` re-fetches the manifest
and applies deltas every 30 s. On validation failure, the rollback keeps
the previous state intact.

## Resource Packs

A resource pack is a mod manifest with only `textures` + `lighting`
keys. Same validation; same loader path.

## Sample

`data/mods/sample-magic/mod.json` demonstrates a minimal valid mod.

## Installing via the API

```bash
curl -X POST http://localhost:8080/api/mods \
  -H 'Content-Type: application/json' \
  -d @ my-mod.json
```
