"""Stable build inputs shared with blueprint_provenance.mjs.

Numbers use finite IEEE-754 doubles, strings use length-prefixed UTF-8, and
object keys sort by UTF-8 bytes. Material and part order affects GLB resources.
"""
import copy
import hashlib
import math
import struct

DERIVED_FIELDS = {'buildReport', 'renderCameras', 'retiredNodes', 'fitReport', 'masks'}
DERIVED_PART_FIELDS = {'originalNodeIndex', 'originalMeshSlot', 'localFrame', 'motionOwners'}


def canonical_bytes(value):
    if value is None:
        return b'n'
    if isinstance(value, bool):
        return b't' if value else b'f'
    if isinstance(value, (int, float)):
        if not math.isfinite(value):
            raise ValueError('build input contains a nonfinite number')
        return b'd' + struct.pack('>d', float(value) if value else 0.)
    if isinstance(value, str):
        encoded = value.encode('utf-8')
        return b's' + str(len(encoded)).encode() + b':' + encoded
    if isinstance(value, list):
        return b'[' + b''.join(canonical_bytes(item) for item in value) + b']'
    if isinstance(value, dict):
        return b'{' + b''.join(canonical_bytes(key) + canonical_bytes(value[key]) for key in sorted(value, key=lambda key: key.encode('utf-8'))) + b'}'
    raise TypeError(f'unsupported build input {type(value)}')


def build_input_sha(design, source_sha):
    inputs = copy.deepcopy({key: value for key, value in design.items() if key not in DERIVED_FIELDS})
    inputs['materials'] = list(inputs['materials'].items())
    parts = []
    for name, part in inputs['partrecipes'].items():
        part = {key: value for key, value in part.items() if key not in DERIVED_PART_FIELDS}
        part.setdefault('animationOwner', 'weapon')
        part.setdefault('visibilityOwner', 'weapon')
        parts.append([name, part])
    inputs['materials'] = [[name, recipe] for name, recipe in inputs['materials']]
    inputs['partrecipes'] = parts
    return hashlib.sha256(canonical_bytes({'design': inputs, 'sourceSha': source_sha})).hexdigest()


def expected_proof_paths(identifier, clip_names):
    clip = next(name for name in ['Draw', 'Reload', 'Attack', 'Throw'] if name in clip_names)
    views = ['side', 'cosmetic-side', 'reverse', 'top', 'underside', 'front', 'three-quarter', f'{clip}-0.5', f'{clip}-1.0']
    return {view: f'.audit/fps-blueprint-pilot-{identifier}-{view.lower()}.png' for view in views}
