"""
FlowerCycle - Blender 4.x Procedural Sacred Flower & PBR Export Pipeline
Run inside Blender:
    blender --background --python scripts/blender_flower_generator.py

Generates the dark botanical lotus-marigold flower with multi-ring curved petals,
procedural normal & roughness shader graph, and exports assets/3d/sacred-flower.glb
for consumption by js/flower-scene-3d.js (Three.js GLTFLoader).
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Vector


def clear_scene():
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.object.delete(use_global=False)


def build_dark_petal_material():
    mat = bpy.data.materials.new(name="DarkBotanicalPetal_PBR")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    links = mat.node_tree.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.24, 0.085, 0.055, 1.0)  # Deep Crimson-Sienna
    bsdf.inputs["Roughness"].default_value = 0.56
    bsdf.inputs["Metallic"].default_value = 0.04
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = 0.65
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18

    tex_coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 28.0
    noise.inputs["Detail"].default_value = 6.0

    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.28

    links.new(tex_coord.outputs["UV"], noise.inputs["Vector"])
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def create_petal_mesh(name, length=1.2, width=0.52, cup=0.22):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs_u, segs_v = 8, 12

    grid = []
    for iv in range(segs_v + 1):
        v = iv / segs_v
        profile_w = math.sin(v * math.pi) ** 0.72 * width * (1.0 - 0.18 * v)
        z_curve = math.sin(v * math.pi * 0.85) * cup + (v ** 2) * 0.12
        y = v * length
        row = []
        for iu in range(segs_u + 1):
            u = (iu / segs_u) * 2.0 - 1.0
            x = u * profile_w * 0.5
            cup_z = (u * u) * 0.16 * (1.0 - 0.35 * v)
            vert = bm.verts.new((x, y, z_curve + cup_z))
            row.append(vert)
        grid.append(row)

    uv_layer = bm.loops.layers.uv.new("UVMap")
    for iv in range(segs_v):
        for iu in range(segs_u):
            f = bm.faces.new((
                grid[iv][iu],
                grid[iv][iu + 1],
                grid[iv + 1][iu + 1],
                grid[iv + 1][iu],
            ))
            f.smooth = True
            uvs = [
                (iu / segs_u, iv / segs_v),
                ((iu + 1) / segs_u, iv / segs_v),
                ((iu + 1) / segs_u, (iv + 1) / segs_v),
                (iu / segs_u, (iv + 1) / segs_v),
            ]
            for loop, uv in zip(f.loops, uvs):
                loop[uv_layer].uv = uv

    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    return mesh


def generate_flower_glb():
    clear_scene()
    petal_mat = build_dark_petal_material()
    root = bpy.data.objects.new("SacredFlowerRoot", None)
    bpy.context.collection.objects.link(root)

    tiers = [
        ("InnerTier", 8, 0.72, 0.32, 0.16, 1.02, 0.18),
        ("MidTier", 13, 1.04, 0.44, 0.20, 0.72, 0.12),
        ("OuterTier", 18, 1.32, 0.50, 0.22, 0.42, 0.06),
    ]

    for tier_name, count, length, width, cup, pitch, base_y in tiers:
        mesh = create_petal_mesh(f"{tier_name}Mesh", length, width, cup)
        mesh.materials.append(petal_mat)
        for i in range(count):
            angle = (i / count) * math.tau + (0.21 if tier_name == "MidTier" else 0.0)
            obj = bpy.data.objects.new(f"{tier_name}_{i}", mesh)
            obj.parent = root
            obj.location = Vector((0.0, 0.0, base_y))
            obj.rotation_euler = Euler((pitch, 0.0, angle), "XYZ")
            bpy.context.collection.objects.link(obj)

    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.30, location=(0, 0, 0.26))
    core = bpy.context.active_object
    core.name = "FlowerThalamusCore"
    core.scale = (1.0, 1.0, 0.58)
    core.parent = root

    out_path = os.path.abspath(
        os.path.join(os.path.dirname(__file__), "..", "assets", "3d", "sacred-flower.glb")
    )
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=out_path, export_format="GLB", export_apply=True)
    print(f"Exported Blender GLB asset to: {out_path}")


if __name__ == "__main__":
    generate_flower_glb()
