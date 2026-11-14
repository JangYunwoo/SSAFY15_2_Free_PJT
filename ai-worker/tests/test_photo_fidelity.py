"""CPU fixtures and injected model interfaces; no real model/GPU execution."""
import io
import json
import struct
import tempfile
import unittest
from types import SimpleNamespace
from unittest.mock import Mock, patch
import conftest  # noqa
import numpy as np
import trimesh
from PIL import Image, ImageDraw, ImageCms
from seoulisland_worker.photo_input import cutout, PhotoInputError
from seoulisland_worker.photo_texture import PhotoTexture, VERSION
from seoulisland_worker.inputs import prepare_image, RejectedInput
from seoulisland_worker.providers import GeneratedMesh, GenerationParams, ProviderError
from seoulisland_worker.providers.hunyuan import HunyuanProvider
from seoulisland_worker.loop import WorkerLoop
from seoulisland_worker.config import WorkerConfig
from seoulisland_worker.photo_colors import project_colors, export_color_glb, srgb_to_linear
from seoulisland_worker.thumbnail import face_albedo
from seoulisland_worker.glb_check import inspect_glb, RejectedOutput


def subject():
    image=Image.new('RGBA',(256,192),(20,200,50,0))
    ImageDraw.Draw(image).rectangle((40,40,216,152),fill=(15,40,220,255))
    return image


class PhotoFidelityTest(unittest.TestCase):
    def test_mask_failure_insufficient_input_and_edge_contact_are_distinct(self):
        for image, model, code in [
            (Image.new('RGB',(128,128),'blue'),lambda i:i,'INPUT_BACKGROUND_REMOVAL_FAILED'),
            (Image.new('RGBA',(128,128),(0,0,0,0)),lambda i:i,'INPUT_PHOTO_SUBJECT_TOO_SMALL'),
        ]:
            with self.assertRaises(PhotoInputError) as error: cutout(image,model)
            self.assertEqual(error.exception.code,code)
        crop=Image.new('RGBA',(100,100),(0,0,0,0));ImageDraw.Draw(crop).rectangle((0,0,50,50),fill='blue')
        with self.assertRaises(PhotoInputError) as error:cutout(crop,lambda i:i)
        self.assertEqual(error.exception.code,'INPUT_PHOTO_EDGE_CONTACT')
        result,info=cutout(subject(),Mock(side_effect=AssertionError('must reuse supplied alpha')))
        self.assertEqual(info['method'],'provided-alpha');self.assertFalse(info['identityVerified'])
        self.assertEqual(result.getpixel((80,80)),(15,40,220,255))

    def test_bad_mask_never_reaches_shape_inference(self):
        provider=HunyuanProvider(WorkerConfig())
        provider._pipeline=Mock();provider._remove_background=lambda i:i
        with patch.dict('sys.modules',{'torch':SimpleNamespace()}):
            with self.assertRaises(PhotoInputError):
                provider.generate({'FRONT':Image.new('RGB',(128,128),'blue')},GenerationParams(generation_mode='REALISTIC_PHOTO'))
        provider._pipeline.assert_not_called()

    def test_photo_single_view_is_not_mirrored_or_drawing_oriented(self):
        provider=HunyuanProvider(WorkerConfig())
        image=subject();views=provider.decode_views({'FRONT':image},generation_mode='REALISTIC_PHOTO')
        self.assertEqual(list(views),['left'])
        np.testing.assert_array_equal(np.asarray(views['left']),np.asarray(image))
        self.assertIsNone(provider._heading)

    def test_icc_to_srgb_actual_pillow_conversion_and_invalid_profile(self):
        image=Image.new('RGB',(128,128),(30,80,200));out=io.BytesIO()
        profile=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes()
        image.save(out,format='PNG',icc_profile=profile)
        result=prepare_image(out.getvalue(),'image/png',normalize_colors=True)
        self.assertEqual(result.as_metadata()['colorSpace'],'icc-to-srgb')
        self.assertEqual(result.image.getpixel((0,0)),(30,80,200,255))
        out=io.BytesIO();image.save(out,format='PNG',icc_profile=b'bad-profile')
        with self.assertRaises(RejectedInput) as error:prepare_image(out.getvalue(),'image/png',normalize_colors=True)
        self.assertEqual(error.exception.code,'INPUT_COLOR_PROFILE_INVALID')
        # LEGACY does not acquire a new ICC failure policy.
        self.assertEqual(prepare_image(out.getvalue(),'image/png').image.size,(128,128))

    def test_linear_rgb_icc_is_converted_to_nonidentical_srgb_pixels(self):
        import struct
        # A valid matrix RGB ICC with linear transfer curves: no downloaded
        # profile and no identity/sRGB-to-sRGB assertion.
        profile=bytearray(ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
        count=struct.unpack_from('>I',profile,128)[0]
        found=set()
        for index in range(count):
            signature,offset,size=struct.unpack_from('>4sII',profile,132+12*index)
            if signature in (b'rTRC',b'gTRC',b'bTRC'):
                self.assertEqual(profile[offset:offset+4],b'para')
                struct.pack_into('>HHI',profile,offset+8,0,0,65536) # gamma 1.0
                found.add(signature)
        self.assertEqual(found,{b'rTRC',b'gTRC',b'bTRC'})
        out=io.BytesIO();Image.new('RGB',(128,128),(64,128,192)).save(out,format='PNG',icc_profile=bytes(profile))
        result=prepare_image(out.getvalue(),'image/png',normalize_colors=True)
        np.testing.assert_allclose(result.image.getpixel((0,0)),(137,188,225,255),atol=1)
        self.assertEqual(result.as_metadata()['colorSpace'],'icc-to-srgb')

    def test_masked_background_cannot_change_observed_colours_or_linear_glb_values(self):
        mesh=trimesh.creation.icosphere(subdivisions=2)
        first=subject();second=subject()
        raw=np.asarray(second).copy();raw[raw[:,:,3]==0,:3]=(255,0,0);second=Image.fromarray(raw)
        a,info=project_colors(mesh,{'front':first},strict_mask=True)
        b,_=project_colors(mesh,{'front':second},strict_mask=True)
        np.testing.assert_allclose(a,b,atol=1e-6)
        expected=srgb_to_linear(np.asarray([15,40,220])/255)
        np.testing.assert_allclose(a,np.tile(expected,(len(a),1)),atol=1e-5)
        self.assertLess(info['coverage'],1)
        loop=WorkerLoop(WorkerConfig(photo_analysis_enabled=False),backend=Mock(),provider=Mock())
        unchanged,report=loop._final_colors(SimpleNamespace(generation_mode='REALISTIC_PHOTO',style_profile={}),GeneratedMesh(mesh,vertex_colors=a),None)
        np.testing.assert_array_equal(unchanged,a);self.assertEqual(report['paletteMode'],'not-applied-photo')
        np.testing.assert_allclose(face_albedo(mesh.faces,len(a),a,stylize=False),a[mesh.faces].mean(axis=1))

    def test_texture_model_contract_export_retains_real_uv_and_material(self):
        mesh=trimesh.creation.box(extents=(1.8,1.45,4.3));mesh.apply_translation((0,.725,0));uv=np.zeros((len(mesh.vertices),2))
        mesh.visual=trimesh.visual.TextureVisuals(uv=uv,image=Image.new('RGB',(16,16),'blue'))
        texture=PhotoTexture('',False);texture.pipeline=Mock(return_value=mesh)
        reference=subject();result=texture.paint(mesh,reference)
        texture.pipeline.assert_called_once_with(mesh,image=reference)
        loop=WorkerLoop(WorkerConfig(photo_analysis_enabled=False),backend=Mock(),provider=Mock())
        colors,_=loop._final_colors(SimpleNamespace(generation_mode='REALISTIC_PHOTO',style_profile={}),GeneratedMesh(result,metadata={'materialMode':VERSION}),None)
        self.assertIsNone(colors)
        blob=export_color_glb(result,colors)
        tree=json.loads(blob[20:20+struct.unpack_from('<I',blob,12)[0]])
        self.assertTrue(tree['textures']);self.assertIn('baseColorTexture',tree['materials'][0]['pbrMetallicRoughness'])
        self.assertNotIn('COLOR_0',tree['meshes'][0]['primitives'][0]['attributes'])
        self.assertIsNotNone(inspect_glb(blob))

    def test_texture_dependencies_fail_closed_without_disabling_shape(self):
        with tempfile.TemporaryDirectory() as root:
            texture=PhotoTexture(root,True)
            with self.assertRaises(ProviderError):texture.load()
            self.assertIsNone(texture.pipeline)
        provider=HunyuanProvider(WorkerConfig(photo_texture_enabled=True))
        provider._pipeline=Mock();provider._remove_background=Mock()
        self.assertTrue(provider.vehicle_capabilities['GAME_DESIGN'])
        self.assertFalse(provider.vehicle_capabilities['REALISTIC_PHOTO'])

    def test_photo_colour_disabled_is_unavailable_and_cannot_succeed_grey(self):
        provider=HunyuanProvider(WorkerConfig(include_color=False))
        provider._pipeline=Mock();provider._remove_background=Mock()
        self.assertFalse(provider.vehicle_capabilities['REALISTIC_PHOTO'])
        loop=WorkerLoop(WorkerConfig(photo_analysis_enabled=False),backend=Mock(),provider=Mock())
        with self.assertRaises(PhotoInputError):
            loop._final_colors(SimpleNamespace(generation_mode='REALISTIC_PHOTO',style_profile={}),GeneratedMesh(trimesh.creation.box()),None)

    def test_texture_step_deadline_propagates_and_restores_pipelines_and_offloads(self):
        class Inner:
            def __init__(self): self._all_hooks=[Mock()]
            def __call__(self,*args,callback_on_step_end=None,**kwargs):
                callback_on_step_end(self,0,0,{'latents':'fixture'})
        class Outer:
            def __init__(self): self.models={name:SimpleNamespace(pipeline=Inner()) for name in ['delight_model','multiview_model']}
            def __call__(self,mesh,image):
                for component in self.models.values():component.pipeline('fixture')
                return mesh
        texture=PhotoTexture('',False);texture.pipeline=Outer()
        originals=[m.pipeline for m in texture.pipeline.models.values()]
        check=Mock(side_effect=[None,None,TimeoutError('fixture deadline')])
        with self.assertRaises(TimeoutError):texture.paint(trimesh.creation.box(),subject(),checkpoint=check)
        self.assertEqual([m.pipeline for m in texture.pipeline.models.values()],originals)
        for original in originals:original._all_hooks[0].offload.assert_called_once()

    def test_missing_texture_or_nonfinite_uv_never_becomes_a_valid_texture_result(self):
        texture=PhotoTexture('',False)
        for invalid_uv in (False,True):
            mesh=trimesh.creation.box();uv=np.zeros((len(mesh.vertices),2))
            if invalid_uv:uv[0,0]=np.nan
            mesh.visual=trimesh.visual.TextureVisuals(uv=uv,material=trimesh.visual.material.PBRMaterial())
            texture.pipeline=Mock(return_value=mesh)
            with self.assertRaises(RejectedOutput):texture.paint(mesh,subject())


if __name__=='__main__':unittest.main()
