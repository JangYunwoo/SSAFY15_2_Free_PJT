"""Targeted fixes from visual review; no rebuilding unrelated outputs."""
import sys
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
import build_extended as e
targets=['worldcup_exterior','worldcup_interior','gocheok_exterior','gocheok_interior','ballpark_exterior','ballpark_interior','seoulforest_exterior','childrenpark_exterior','botanic_interior','sebitseom_exterior']
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else []
for name in (args or targets):e.a.run(name)
