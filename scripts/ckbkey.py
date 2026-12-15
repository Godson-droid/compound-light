#!/usr/bin/env python3
"""Minimal CKB testnet key/address helper (secp256k1 + blake160 + bech32m)."""
import hashlib, sys, os, json

P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2f
N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141
G = (0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798,
     0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8)
SIGHASH_CODE_HASH = bytes.fromhex(
    "9bd7e06f3ecf4be0f2fcd2188b23f1b9fcc88e5d4b65a8637b17723bbda3cce8")

def add(a, b):
    if a is None: return b
    if b is None: return a
    x1, y1 = a; x2, y2 = b
    if x1 == x2 and (y1 + y2) % P == 0: return None
    if a == b:
        m = (3 * x1 * x1) * pow(2 * y1, P - 2, P) % P
    else:
        m = (y2 - y1) * pow((x2 - x1) % P, P - 2, P) % P
    x3 = (m * m - x1 - x2) % P
    return (x3, (m * (x1 - x3) - y1) % P)

def mul(k, point=G):
    r = None
    while k:
        if k & 1: r = add(r, point)
        point = add(point, point); k >>= 1
    return r

def pubkey_compressed(priv: bytes) -> bytes:
    x, y = mul(int.from_bytes(priv, "big"))
    return bytes([0x02 | (y & 1)]) + x.to_bytes(32, "big")

def blake160(data: bytes) -> bytes:
    return hashlib.blake2b(data, digest_size=32, person=b"ckb-default-hash").digest()[:20]

# bech32m
CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l"
def bech32_polymod(values):
    chk = 1
    gen = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3]
    for v in values:
        b = chk >> 25; chk = ((chk & 0x1ffffff) << 5) ^ v
        for i in range(5):
            if (b >> i) & 1: chk ^= gen[i]
    return chk

def hrp_expand(hrp):
    return [ord(c) >> 5 for c in hrp] + [0] + [ord(c) & 31 for c in hrp]

def convertbits(data, frm, to, pad=True):
    acc = bits = 0; ret = []; maxv = (1 << to) - 1
    for v in data:
        acc = (acc << frm) | v; bits += frm
        while bits >= to:
            bits -= to; ret.append((acc >> bits) & maxv)
    if pad and bits: ret.append((acc << (to - bits)) & maxv)
    return ret

def bech32m_encode(hrp, payload: bytes) -> str:
    data = convertbits(payload, 8, 5)
    const = 0x2bc830a3
    pm = bech32_polymod(hrp_expand(hrp) + data + [0] * 6) ^ const
    checksum = [(pm >> 5 * (5 - i)) & 31 for i in range(6)]
    return hrp + "1" + "".join(CHARSET[d] for d in data + checksum)

def address_of(priv: bytes) -> str:
    args = blake160(pubkey_compressed(priv))
    payload = b"\x00" + SIGHASH_CODE_HASH + b"\x01" + args
    return bech32m_encode("ckt", payload)

def lock_args_of(priv: bytes) -> str:
    return "0x" + blake160(pubkey_compressed(priv)).hex()

if __name__ == "__main__":
    # usage: ckbkey.py <node_dir>  -> writes ckb/key if absent, prints json
    node = sys.argv[1]
    keypath = os.path.join(node, "ckb", "key")
    os.makedirs(os.path.dirname(keypath), exist_ok=True)
    if os.path.exists(keypath):
        raw = open(keypath).read().strip()
        priv = bytes.fromhex(raw[2:] if raw.startswith("0x") else raw)
    else:
        while True:
            priv = os.urandom(32)
            if 0 < int.from_bytes(priv, "big") < N: break
        with open(keypath, "w") as f: f.write(priv.hex())
        os.chmod(keypath, 0o600)
    print(json.dumps({"address": address_of(priv), "lock_args": lock_args_of(priv)}))
