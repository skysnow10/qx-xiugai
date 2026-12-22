/*
 * 蜜雪冰城 签到 + 雪王币查询（QuantumultX）
 * 仓库: https://github.com/skysnow10/qx-xiugai
 * 路径: checkin/mixue.js
 *
 * ===== QX 配置（三块都要加）=====
 * [rewrite_local]
 * ^https:\/\/mxsa\.mxbc\.net\/ url script-request-header https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/mixue.js
 *
 * [task_local]
 * 30 8 * * * https://raw.githubusercontent.com/skysnow10/qx-xiugai/main/checkin/mixue.js, tag=蜜雪冰城签到, enabled=true
 *
 * [MITM]
 * hostname = mxsa.mxbc.net
 *
 * ===== 说明 =====
 * 用抓到的 Access-Token 跑，不需要青龙那套 wx_server。
 * 蜜雪接口的 sign 是 RSA-SHA256（私钥内置在脚本里，public 私钥是公开在官方小程序包里的），
 * QX 没有 crypto 模块，所以脚本内自带纯 JS 的 RSA 签名实现。
 * 服务端会校验小程序版本号，蜜雪发新版后改下面 APP_VERSION。
 * 签到先 GET，若返回「需要升级版本」会自动改 POST 重试一次。
 * 抓包时若命中 signin 接口，会输出 [侦察] 开头的真实请求方法、URL 和全套请求头。
 */

var APP_ID = "d82be6bbc1da11eb9dd000163e122ecb";
var API_BASE = "https://mxsa.mxbc.net/api";
var APP_VERSION = "2.8.80";
var PREFS_TOKEN = "mxbc_auth_info";
var DEBUG = true;
var UA_MINI = "Mozilla/5.0 (Windows NT 6.1; WOW64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/81.0.4044.138 Safari/537.36 MicroMessenger/7.0.4.501 NetType/WIFI MiniProgramEnv/Windows WindowsWechat/WMPF";
var REFERER = "https://servicewechat.com/wx7696c66d2245d107/59/page-frame.html";


function log(msg) {
  if (DEBUG) {
    console.log("[MXBC] " + msg);
  }
}

function getHeader(headers, name) {
  if (!headers) {
    return "";
  }
  var keys = Object.keys(headers);
  var target = name.toLowerCase();
  for (var i = 0; i < keys.length; i++) {
    if (keys[i].toLowerCase() === target) {
      return headers[keys[i]] || "";
    }
  }
  return "";
}
/* 纯 JS：SHA-256 + RSA-SHA256 PKCS#1 v1.5 签名（ES5，无 crypto 依赖） */

/* ---------- base64 ---------- */
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
function b64ToBytes(str) {
  var out = [], i, j, buf = 0, bits = 0, v;
  var clean = String(str).replace(/[^A-Za-z0-9+\/=]/g, "");
  for (i = 0; i < clean.length; i++) {
    var ch = clean.charAt(i);
    if (ch === "=") break;
    v = B64.indexOf(ch);
    if (v < 0) continue;
    buf = (buf << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buf >> bits) & 0xff);
    }
  }
  return out;
}
function bytesToB64(bytes) {
  var out = "", i = 0, b0, b1, b2;
  for (; i + 2 < bytes.length; i += 3) {
    b0 = bytes[i]; b1 = bytes[i + 1]; b2 = bytes[i + 2];
    out += B64.charAt(b0 >> 2) + B64.charAt(((b0 & 3) << 4) | (b1 >> 4)) +
           B64.charAt(((b1 & 15) << 2) | (b2 >> 6)) + B64.charAt(b2 & 63);
  }
  if (i < bytes.length) {
    b0 = bytes[i];
    if (i + 1 < bytes.length) {
      b1 = bytes[i + 1];
      out += B64.charAt(b0 >> 2) + B64.charAt(((b0 & 3) << 4) | (b1 >> 4)) +
             B64.charAt((b1 & 15) << 2) + "=";
    } else {
      out += B64.charAt(b0 >> 2) + B64.charAt((b0 & 3) << 4) + "==";
    }
  }
  return out;
}

/* ---------- SHA-256 ---------- */
var SHA256_K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2
];
function rrot(x, n) { return ((x >>> n) | (x << (32 - n))) >>> 0; }
function sha256Bytes(bytes) {
  var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  var msg = bytes.slice();
  var len = bytes.length;
  var bitsHi = Math.floor(len / 536870912);
  var bitsLo = (len * 8) % 4294967296;
  msg.push(0x80);
  while (msg.length % 64 !== 56) { msg.push(0); }
  msg.push((bitsHi >>> 24) & 255, (bitsHi >>> 16) & 255, (bitsHi >>> 8) & 255, bitsHi & 255);
  msg.push((bitsLo >>> 24) & 255, (bitsLo >>> 16) & 255, (bitsLo >>> 8) & 255, bitsLo & 255);

  var w = new Array(64);
  for (var off = 0; off < msg.length; off += 64) {
    var i;
    for (i = 0; i < 16; i++) {
      w[i] = ((msg[off + i * 4] << 24) | (msg[off + i * 4 + 1] << 16) |
              (msg[off + i * 4 + 2] << 8) | msg[off + i * 4 + 3]) >>> 0;
    }
    for (i = 16; i < 64; i++) {
      var s0 = (rrot(w[i - 15], 7) ^ rrot(w[i - 15], 18) ^ (w[i - 15] >>> 3)) >>> 0;
      var s1 = (rrot(w[i - 2], 17) ^ rrot(w[i - 2], 19) ^ (w[i - 2] >>> 10)) >>> 0;
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }
    var a = H[0], b = H[1], c = H[2], d = H[3], e = H[4], f = H[5], g = H[6], h = H[7];
    for (i = 0; i < 64; i++) {
      var S1 = (rrot(e, 6) ^ rrot(e, 11) ^ rrot(e, 25)) >>> 0;
      var ch = ((e & f) ^ (~e & g)) >>> 0;
      var t1 = (h + S1 + ch + SHA256_K[i] + w[i]) >>> 0;
      var S0 = (rrot(a, 2) ^ rrot(a, 13) ^ rrot(a, 22)) >>> 0;
      var maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      var t2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + t1) >>> 0;
      d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0; H[1] = (H[1] + b) >>> 0; H[2] = (H[2] + c) >>> 0; H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0; H[5] = (H[5] + f) >>> 0; H[6] = (H[6] + g) >>> 0; H[7] = (H[7] + h) >>> 0;
  }
  var out = [];
  for (var k = 0; k < 8; k++) {
    out.push((H[k] >>> 24) & 255, (H[k] >>> 16) & 255, (H[k] >>> 8) & 255, H[k] & 255);
  }
  return out;
}

/* ---------- 16 位 limb 大数 ---------- */
function bytesToLimbs(bs) {
  var a = [], i = bs.length;
  while (i > 0) {
    var lo = bs[i - 1];
    var hi = (i - 2 >= 0) ? bs[i - 2] : 0;
    a.push(lo | (hi << 8));
    i -= 2;
  }
  while (a.length > 1 && a[a.length - 1] === 0) { a.pop(); }
  return a;
}
function limbsToBytes(a, byteLen) {
  var out = [], i;
  for (i = 0; i < a.length; i++) {
    out.push(a[i] & 0xff, (a[i] >> 8) & 0xff);
  }
  while (out.length < byteLen) { out.push(0); }
  if (out.length > byteLen) { out = out.slice(0, byteLen); }
  out.reverse();
  return out;
}

function mulTo(a, b, s) {
  var t = new Array(2 * s + 1), i, j;
  for (i = 0; i < 2 * s + 1; i++) { t[i] = 0; }
  for (i = 0; i < s; i++) {
    var ai = a[i] || 0, carry = 0;
    for (j = 0; j < s; j++) {
      var uv = t[i + j] + ai * (b[j] || 0) + carry;
      t[i + j] = uv & 0xffff;
      carry = Math.floor(uv / 65536);
    }
    t[i + s] += carry;
  }
  return t;
}

function reduce(t, n, n0inv, s) {
  var i, j, m, carry, uv;
  for (i = 0; i < s; i++) {
    m = (65536 - ((t[i] * n0inv) & 0xffff)) & 0xffff;  // m = -t[i]*n0inv mod 2^16
    carry = 0;
    for (j = 0; j < s; j++) {
      uv = t[i + j] + m * n[j] + carry;
      t[i + j] = uv & 0xffff;
      carry = Math.floor(uv / 65536);
    }
    var k = i + s;
    while (carry > 0) {
      uv = t[k] + carry;
      t[k] = uv & 0xffff;
      carry = Math.floor(uv / 65536);
      k++;
    }
  }
  var r = t.slice(s, 2 * s + 1);
  while (r.length < s + 1) { r.push(0); }
  return r;
}

function cmpLimbs(a, b, s) {
  for (var i = s; i >= 0; i--) {
    var av = a[i] || 0, bv = b[i] || 0;
    if (av !== bv) { return av > bv ? 1 : -1; }
  }
  return 0;
}
function subLimbs(a, b, s) {
  var r = new Array(s + 1), i, borrow = 0;
  for (i = 0; i <= s; i++) {
    var av = (a[i] || 0) - (b[i] || 0) - borrow;
    if (av < 0) { av += 65536; borrow = 1; } else { borrow = 0; }
    r[i] = av;
  }
  return r;
}

function calcN0inv(n0) {
  // 求 n0 在 mod 2^16 下的逆元
  var x = 1, i;
  for (i = 0; i < 5; i++) {
    x = (x * (2 - ((n0 * x) & 0xffff))) & 0xffff;
    if (x < 0) { x += 65536; }
  }
  return ((x & 0xffff) * (2 - ((n0 * x) & 0xffff))) & 0xffff;
}

function doubleMod(x, n, s) {
  var r = new Array(s + 1), i, carry = 0;
  for (i = 0; i < s; i++) {
    var uv = x[i] * 2 + carry;
    r[i] = uv & 0xffff;
    carry = Math.floor(uv / 65536);
  }
  r[s] = carry;
  if (cmpLimbs(r, n, s) >= 0) { r = subLimbs(r, n, s); }
  return r;
}

function modPow(base, exp, n) {
  var s = n.length, i;
  var n0inv = calcN0inv(n[0]);
  function mm(a, b) {
    var t = mulTo(a, b, s);
    var r = reduce(t, n, n0inv, s);
    if (cmpLimbs(r, n, s) >= 0) { r = subLimbs(r, n, s); }
    return r;
  }
  // R mod n
  var rmod = new Array(s + 1);
  for (i = 0; i <= s; i++) { rmod[i] = 0; }
  rmod[0] = 1;
  for (i = 0; i < 16 * s; i++) { rmod = doubleMod(rmod, n, s); }
  // R^2 mod n
  var r2 = rmod.slice();
  for (i = 0; i < 16 * s; i++) { r2 = doubleMod(r2, n, s); }

  var one = new Array(s + 1);
  for (i = 0; i <= s; i++) { one[i] = 0; }
  one[0] = 1;

  var a = mm(base, r2);
  var x = mm(one, r2);
  var bl = 0;
  for (i = s - 1; i >= 0; i--) {
    if (exp[i]) { bl = i * 16 + 16; break; }
  }
  for (i = bl - 1; i >= 0; i--) {
    x = mm(x, x);
    if ((exp[i >> 4] >> (i & 15)) & 1) { x = mm(x, a); }
  }
  return mm(x, one);
}

/* ---------- DER ---------- */
function readDer(bytes, pos) {
  var tag = bytes[pos], len = bytes[pos + 1], off = pos + 2;
  if (len & 0x80) {
    var nb = len & 0x7f, l = 0;
    for (var i = 0; i < nb; i++) { l = l * 256 + bytes[off + i]; }
    off += nb;
    len = l;
  }
  return { tag: tag, content: bytes.slice(off, off + len), next: off + len };
}

function parsePem(pem) {
  var body = pem.replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
  var der = b64ToBytes(body);
  var top = readDer(der, 0);
  var p = 0;
  var seq = top.content;
  var el = readDer(seq, p); // version
  p = el.next;
  // PKCS#8 包了一层：SEQUENCE{ ver, AlgorithmIdentifier, OCTET STRING(内层 PKCS#1) }
  var second = readDer(seq, p);
  if (second.tag === 0x30) {
    var oct = readDer(seq, second.next);
    var inner = readDer(oct.content, 0);
    seq = inner.content;
    p = 0;
    el = readDer(seq, p); // 内层 version
    p = el.next;
  }
  el = readDer(seq, p); var nBytes = el.content; p = el.next;
  el = readDer(seq, p); p = el.next;      // e
  el = readDer(seq, p); var dBytes = el.content; p = el.next;
  // 去掉前导 0
  while (nBytes.length > 1 && nBytes[0] === 0) { nBytes = nBytes.slice(1); }
  while (dBytes.length > 1 && dBytes[0] === 0) { dBytes = dBytes.slice(1); }
  return { n: nBytes, d: dBytes };
}

/* ---------- 签名 ---------- */
var SHA256_DIGEST_INFO = [0x30,0x31,0x30,0x0d,0x06,0x09,0x60,0x86,0x48,0x01,0x65,0x03,0x04,0x02,0x01,0x05,0x00,0x04,0x20];

function strToBytes(s) {
  var out = [], i, c;
  for (i = 0; i < s.length; i++) {
    c = s.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c < 0x10000) {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    } else {
      out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 0x3f), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return out;
}

function rsaSign(pem, content) {
  var key = parsePem(pem);
  var nL = bytesToLimbs(key.n);
  var dL = bytesToLimbs(key.d);
  var s = nL.length;
  while (dL.length < s) { dL.push(0); }
  while (nL.length < s) { nL.push(0); }

  var hash = sha256Bytes(strToBytes(content));
  var t = SHA256_DIGEST_INFO.concat(hash);
  var k = key.n.length;
  var em = [0x00, 0x01];
  var psLen = k - t.length - 3;
  for (var i = 0; i < psLen; i++) { em.push(0xff); }
  em.push(0x00);
  em = em.concat(t);

  var mL = bytesToLimbs(em);
  while (mL.length < s) { mL.push(0); }

  var sig = modPow(mL, dL, nL);
  var sigBytes = limbsToBytes(sig, k);
  var b64 = bytesToB64(sigBytes);
  return b64.replace(/\//g, "_").replace(/\+/g, "-");
}


/* ==================== 业务 ==================== */
var MX_PEM = "-----BEGIN PRIVATE KEY-----" +
"MIIEvwIBADANBgkqhkiG9w0BAQEFAASCBKkwggSlAgEAAoIBAQCtypUdHZJKlQ9L" +
"L6lIJSphnhqjke7HclgWuWDRWvzov30du235cCm13mqJ3zziqLCwstdQkuXo9sOP" +
"Ih94t6nzBHTuqYA1whrUnQrKfv9X4/h3QVkzwT+xWflE+KubJZoe+daLKkDeZjVW" +
"nUku8ov0E5vwADACfntEhAwiSZUALX9UgNDTPbj5ESeII+VztZ/KOFsRHMTfDb1G" +
"IR/dAc1mL5uYbh0h2Fa/fxRPgf7eJOeWGiygesl3CWj0Ue13qwX9PcG7klJXfToI" +
"576MY+A7027a0aZ49QhKnysMGhTdtFCksYG0lwPz3bIR16NvlxNLKanc2h+ILTFQ" +
"bMW/Y3DRAgMBAAECggEBAJGTfX6rE6zX2bzASsu9HhgxKN1VU6/L70/xrtEPp4SL" +
"SpHKO9/S/Y1zpsigr86pQYBx/nxm4KFZewx9p+El7/06AX0djOD7HCB2/+AJq3iC" +
"5NF4cvEwclrsJCqLJqxKPiSuYPGnzji9YvaPwArMb0Ff36KVdaHRMw58kfFys5Y2" +
"HvDqh4x+sgMUS7kSEQT4YDzCDPlAoEFgF9rlXnh0UVS6pZtvq3cR7pR4A9hvDgX9" +
"wU6zn1dGdy4MEXIpckuZkhwbqDLmfoHHeJc5RIjRP7WIRh2CodjetgPFE+SV7Sdj" +
"ECmvYJbet4YLg+Qil0OKR9s9S1BbObgcbC9WxUcrTgECgYEA/Yj8BDfxcsPK5ebE" +
"9N2teBFUJuDcHEuM1xp4/tFisoFH90JZJMkVbO19rddAMmdYLTGivWTyPVsM1+9s" +
"tq/NwsFJWHRUiMK7dttGiXuZry+xvq/SAZoitgI8tXdDXMw7368vatr0g6m7ucBK" +
"jZWxSHjK9/KVquVr7BoXFm+YxaECgYEAr3sgVNbr5ovx17YriTqe1FLTLMD5gPrz" +
"ugJj7nypDYY59hLlkrA/TtWbfzE+vfrN3oRIz5OMi9iFk3KXFVJMjGg+M5eO9Y8m" +
"14e791/q1jUuuUH4mc6HttNRNh7TdLg/OGKivE+56LEyFPir45zw/dqwQM3jiwIz" +
"yPz/+bzmfTECgYATxrOhwJtc0FjrReznDMOTMgbWYYPJ0TrTLIVzmvGP6vWqG8rI" +
"S8cYEA5VmQyw4c7G97AyBcW/c3K1BT/9oAj0wA7wj2JoqIfm5YPDBZkfSSEcNqqy" +
"5Ur/13zUytC+VE/3SrrwItQf0QWLn6wxDxQdCw8J+CokgnDAoehbH6lTAQKBgQCE" +
"67T/zpR9279i8CBmIDszBVHkcoALzQtU+H6NpWvATM4WsRWoWUx7AJ56Z+joqtPK" +
"G1WztkYdn/L+TyxWADLvn/6Nwd2N79MyKyScKtGNVFeCCJCwoJp4R/UaE5uErBNn" +
"OH+gOJvPwHj5HavGC5kYENC1Jb+YCiEDu3CB0S6d4QKBgQDGYGEFMZYWqO6+LrfQ" +
"ZNDBLCI2G4+UFP+8ZEuBKy5NkDVqXQhHRbqr9S/OkFu+kEjHLuYSpQsclh6XSDks" +
"5x/hQJNQszLPJoxvGECvz5TN2lJhuyCupS50aGKGqTxKYtiPHpWa8jZyjmanMKnE" +
"dOGyw/X4SFyodv8AEloqd81yGg==" +
"-----END PRIVATE KEY-----";

function mxSign(content) {
  return rsaSign(MX_PEM, content);
}

function maskPhone(phone) {
  return String(phone || "").replace(/^(\d{3})\d{4}(\d{4})$/, "$1****$2");
}

function mxHeaders(token) {
  return {
    "Access-Token": token,
    "user-agent": UA_MINI,
    "xweb_xhr": "1",
    "content-type": "application/json",
    "accept": "*/*",
    "referer": REFERER,
    "accept-language": "en-us,en",
    "version": APP_VERSION
  };
}

function requestSigned(method, path, body, token) {
  var t = Date.now();
  var content = "appId=" + APP_ID + "&t=" + t;
  var sq;
  try {
    sq = mxSign(content);
  } catch (e) {
    log("签名失败：" + e);
    return Promise.resolve(null);
  }
  var url = API_BASE + path + "?appId=" + APP_ID + "&t=" + t + "&sign=" + sq;
  log("→ " + method + " " + path + " version=" + APP_VERSION);
  var opt = { url: url, method: method, headers: mxHeaders(token) };
  if (method === "POST") {
    opt.body = JSON.stringify(body || {});
  }
  return $task.fetch(opt).then(function (resp) {
    var text = resp && resp.body ? String(resp.body) : "";
    var st = resp ? (typeof resp.statusCode !== "undefined" ? resp.statusCode : resp.status) : "无状态";
    log("← " + st + " " + text.substring(0, 300));
    var j = null;
    try {
      j = JSON.parse(text);
    } catch (e) {}
    return j;
  }, function (err) {
    log("✗ " + path + " 请求失败：" + (err && err.error ? err.error : ""));
    return null;
  });
}

function signedGet(path, token) {
  return requestSigned("GET", path, null, token);
}

function doSignin(token) {
  return signedGet("/v1/customer/signin", token).then(function (r) {
    if (r && r.code === 0) {
      return { res: r, how: "GET" };
    }
    log("GET 签到未通过：" + (r ? (r.msg || r.code) : "无返回") + "，改用 POST 重试");
    return requestSigned("POST", "/v1/customer/signin", {}, token).then(function (r2) {
      return { res: r2, how: "POST" };
    });
  });
}

function finish(title, body) {
  log("结束：" + title + " | " + body);
  $notify("蜜雪冰城签到", title, body);
  $done();
}

function runTask() {
  var raw = $prefs.valueForKey(PREFS_TOKEN);
  if (!raw) {
    finish("没有凭证", "先打开蜜雪冰城小程序进会员页，让 QX 抓一次 Access-Token");
    return;
  }
  var info = null;
  try {
    info = JSON.parse(raw);
  } catch (e) {}
  if (!info || !info.token) {
    finish("凭证异常", "在 QX 里删掉 mxbc_auth_info 后重新抓一次");
    return;
  }
  log("使用凭证 token长度=" + info.token.length);

  doSignin(info.token).then(function (out) {
    var signRes = out.res;
    log("签到方式：" + out.how);
    var signMsg;
    if (signRes && signRes.code === 0 && signRes.data) {
      signMsg = "签到成功，累计 " + signRes.data.ruleValueGrowth + " 天，本次 +" + signRes.data.ruleValuePoint;
    } else if (signRes && signRes.code === 0) {
      signMsg = "签到成功（接口未返回天数）";
    } else {
      signMsg = "签到未成功：" + (signRes ? (signRes.msg || ("code " + signRes.code)) : "无返回");
    }
    log("签到结果：" + signMsg);

    return signedGet("/v1/customer/info", info.token).then(function (mRes) {
      var mMsg;
      if (mRes && mRes.code === 0 && mRes.data) {
        mMsg = "雪王币 " + mRes.data.customerPoint + "，手机号 " + (maskPhone(mRes.data.mobilePhone) || "未绑定");
      } else {
        mMsg = "会员信息异常：" + (mRes ? (mRes.msg || ("code " + mRes.code)) : "无返回");
      }
      log("会员：" + mMsg);
      finish(signMsg, mMsg);
    });
  });
}

/* ==================== 抓包模式 ==================== */
function capture() {
  var headers = $request.headers || {};
  var url = $request.url || "";
  if (url.indexOf("/signin") >= 0) {
    log("[侦察] " + ($request.method || "?") + " " + url);
    try {
      log("[侦察] headers=" + JSON.stringify(headers).substring(0, 900));
    } catch (e) {}
    if (typeof $request.body !== "undefined" && $request.body) {
      log("[侦察] body=" + String($request.body).substring(0, 400));
    }
  }
  var token = getHeader(headers, "access-token");
  if (!token) {
    log("这次请求没带 Access-Token，跳过：" + ($request.url || ""));
    $done({});
    return;
  }
  var old = $prefs.valueForKey(PREFS_TOKEN);
  var oldToken = "";
  if (old) {
    try {
      oldToken = JSON.parse(old).token || "";
    } catch (e) {}
  }
  var info = {
    token: token,
    ua: getHeader(headers, "user-agent") || UA_MINI,
    updateTime: Date.now()
  };
  $prefs.setValueForKey(JSON.stringify(info), PREFS_TOKEN);
  log("凭证已保存 token长度=" + token.length);
  if (token !== oldToken) {
    $notify("蜜雪冰城", "✅ 凭证已保存", "定时任务可以自动签到了");
  }
  $done({});
}

/* ==================== 入口 ==================== */
if (typeof $request !== "undefined") {
  capture();
} else if (typeof $task !== "undefined" && typeof $task.fetch === "function") {
  runTask();
} else {
  log("当前环境不是 QuantumultX，脚本没做事");
  $done();
}
