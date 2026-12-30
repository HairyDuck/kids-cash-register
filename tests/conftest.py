import os
import tempfile

os.environ["KIDS_TILL_DATA"] = tempfile.mkdtemp(prefix="kids-till-")
