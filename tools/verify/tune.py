#!/usr/bin/env python3
# usage: tune.py <nucleus file> <period p> <re c'> <im c'> <out file> <zoom>
# estimate of the minibrot of period p*q inside the copy of period p (nucleus file), for a
# main-set nucleus c' of period q: c = n + c' / (beta lambda^2)
import sys, mpmath as mp
mp.mp.dps = 120
l = open(sys.argv[1]).read().split(); n = mp.mpc(mp.mpf(l[0]), mp.mpf(l[1])); p = int(sys.argv[2])
cp = mp.mpc(mp.mpf(sys.argv[3]), mp.mpf(sys.argv[4]))
z = mp.mpc(0); lam = mp.mpc(1); beta = mp.mpc(1)
for k in range(1, p): z = z*z + n; lam *= 2*z; beta += 1/lam
c = n + cp / (beta*lam*lam)
open(sys.argv[5], 'w').write(f"{mp.nstr(c.real, 100, min_fixed=-1, max_fixed=1)}\n{mp.nstr(c.imag, 100, min_fixed=-1, max_fixed=1)}\n{sys.argv[6]}\n")
