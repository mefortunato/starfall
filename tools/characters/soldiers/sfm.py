"""The .sfm model file: 'SFM1', uint32 header length, JSON header { ...meta, arrays: { name: [type, itemSize, count, byteOffset, scale, bias] } }, then the arrays, gzipped as a whole."""
import gzip, io, json, os, struct
import numpy as np

TY = {"u1": np.uint8, "i1": np.int8, "u2": np.uint16, "i2": np.int16, "u4": np.uint32}


class File:
    def __init__(self, **meta):
        self.meta, self.arrays, self.buf = meta, {}, io.BytesIO()

    def add(self, name, a, ty, lo=None, hi=None):
        """lo..hi given: quantised over that range; else stored as integers"""
        a = np.asarray(a); a = a.reshape(len(a), -1); sc, bi = 1.0, 0.0
        if lo is not None:
            info = np.iinfo(TY[ty]); sc = (hi - lo) / (int(info.max) - int(info.min)); bi = lo - info.min * sc; a = np.clip(np.round((a - bi) / sc), info.min, info.max)
        self.buf.write(b"\0" * (-self.buf.tell() % 4)); self.arrays[name] = [ty, a.shape[1], a.shape[0], self.buf.tell(), sc, bi]; self.buf.write(a.astype(TY[ty]).tobytes())

    def write(self, path):
        h = json.dumps({**self.meta, "arrays": self.arrays}, separators=(",", ":")).encode(); h += b" " * (-len(h) % 4)
        open(path, "wb").write(gzip.compress(b"SFM1" + struct.pack("<I", len(h)) + h + self.buf.getvalue(), 9, mtime=0))
        print(os.path.basename(path), os.path.getsize(path) // 1024, "KB")
