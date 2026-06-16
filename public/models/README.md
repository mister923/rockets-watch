# Rocket models

Drop converted `.glb` / `.gltf` rocket models in this folder and reference
them as `/models/<file>.glb` from team presets (`src/data/sampleTeams.ts`)
or the control page's *Model URL* field.

No model present → the built-in placeholder rocket renders instead.

## CAD → glTF workflow

1. Export from your CAD tool (SolidWorks, Fusion 360, Onshape...) to STEP/STL.
2. Import into Blender and export as **.glb** (`File → Export → glTF 2.0`).
3. Keep the polygon count broadcast-friendly (< ~200k triangles).
4. Use baked or simple PBR materials — heavy texture sets slow loading.
5. Center the model on the origin before export if you can; the overlay
   auto-centers and auto-scales regardless.
6. Model appears sideways? Fix it live with the Rot X/Y/Z controls on /control.
7. Model too large/small after auto-fit? Use the Scale slider on /control.
