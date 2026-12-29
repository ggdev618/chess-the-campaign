# Renders a tree from the side as flat colour (with a little shade between leaves), direction of surface, and outline.
import bpy, sys, math, mathutils
src, out, size = sys.argv[-3], sys.argv[-2], int(sys.argv[-1])
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc=bpy.context.scene
ms=[o for o in sc.objects if o.type=='MESH']
pts=[o.matrix_world@mathutils.Vector(c) for o in ms for c in o.bound_box]
lo=[min(p[i] for p in pts) for i in range(3)]; hi=[max(p[i] for p in pts) for i in range(3)]
print('SIZE',lo,hi,len(ms),sum(len(o.data.polygons) for o in ms))
wide=max(hi[0]-lo[0],hi[2]-lo[2])
cam=bpy.data.cameras.new('c'); cam.type='ORTHO'; cam.ortho_scale=wide*1.01
co=bpy.data.objects.new('c',cam); sc.collection.objects.link(co); sc.camera=co
co.location=((lo[0]+hi[0])/2, lo[1]-20, lo[2]+wide*1.01/2); co.rotation_euler=(math.pi/2,0,0); cam.clip_end=200
sc.render.engine='CYCLES'; sc.cycles.samples=24; sc.cycles.use_denoising=False
sc.render.resolution_x=sc.render.resolution_y=size; sc.render.film_transparent=True
sc.view_settings.view_transform='Raw'; sc.render.image_settings.file_format='PNG'; sc.render.image_settings.color_mode='RGBA'
sc.render.image_settings.color_depth='8'
for m in {s.material for o in ms for s in o.material_slots if s.material}:
    nt=m.node_tree; b=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'); o=next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL')
    m['base']=1
def shade(kind):
    for m in {s.material for ob in ms for s in ob.material_slots if s.material}:
        nt=m.node_tree; b=next(n for n in nt.nodes if n.type=='BSDF_PRINCIPLED'); o=next(n for n in nt.nodes if n.type=='OUTPUT_MATERIAL')
        N=nt.nodes.new; L=nt.links.new
        e=N('ShaderNodeEmission')
        if kind=='color':
            ao=N('ShaderNodeAmbientOcclusion'); ao.inputs['Distance'].default_value=wide*0.09; ao.samples=4
            c=b.inputs['Base Color']
            if c.is_linked: L(c.links[0].from_socket, ao.inputs['Color'])
            else: ao.inputs['Color'].default_value=c.default_value
            g=N('ShaderNodeGamma'); g.inputs['Gamma'].default_value=1/2.2; L(ao.outputs['Color'],g.inputs['Color']); L(g.outputs['Color'],e.inputs['Color'])
        else:
            geo=N('ShaderNodeNewGeometry'); v=N('ShaderNodeVectorMath'); v.operation='MULTIPLY_ADD'
            v.inputs[1].default_value=(.5,.5,.5); v.inputs[2].default_value=(.5,.5,.5)
            L(geo.outputs['Normal'],v.inputs[0]); L(v.outputs[0],e.inputs['Color'])
        a=b.inputs['Alpha']
        if a.is_linked:
            t=N('ShaderNodeBsdfTransparent'); mx=N('ShaderNodeMixShader'); L(a.links[0].from_socket,mx.inputs['Fac']); L(t.outputs[0],mx.inputs[1]); L(e.outputs[0],mx.inputs[2]); L(mx.outputs[0],o.inputs['Surface'])
        else: L(e.outputs[0],o.inputs['Surface'])
for k in ('color','normal'):
    shade(k); sc.render.filepath=f'{out}-{k}.png'; bpy.ops.render.render(write_still=True)
