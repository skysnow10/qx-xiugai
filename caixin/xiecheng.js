/*
 * 携程旅行 App 开屏 + 弹窗 + 横幅去广告（QuantumultX 重写脚本）
 * 命中接口：https://m.ctrip.com/restapi/soa2/13916/json/tripAds
 * 处理：删 templateType 含 SPLASH（开屏）/ POP_AD（弹窗）/ FEEDS_BANNER（信息流内横幅）/ BANNER_ADS（固定横幅位）/ IMAGE_COMMON（通用图片广告位）的广告
 * 注意：POP_AD 会命中签到领券、会员日这类正规活动弹窗；横幅与图片位会命中正规活动图，如遇首页留白需回退 IMAGE_COMMON
 * 小程序（tripAds.json）为固定高度广告位：清空后会把空 seat 整体摘掉，避免前端露出默认占位图
 * 日志会打印保留项的「模板名x条数」，并逐条列出文案与跳转链接，便于识别哪几条是促销广告
 * 日志前缀：[CTRIP-ADS]
 */

(function () {
  function statOf(list) {
    var map = {};
    var order = [];
    for (var k = 0; k < list.length; k++) {
      var name = list[k] || "(空)";
      if (!map[name]) {
        map[name] = 0;
        order.push(name);
      }
      map[name] = map[name] + 1;
    }
    var out = [];
    for (var m = 0; m < order.length; m++) {
      out.push(order[m] + "x" + map[order[m]]);
    }
    return out.join(", ");
  }

  function pickTexts(o, depth, bag) {
    if (!o || typeof o !== "object" || depth > 3) {
      return;
    }
    for (var k in o) {
      var v = o[k];
      if (typeof v === "string") {
        if (!v || v.length > 90) {
          continue;
        }
        if (v.indexOf("http") === 0) {
          if (!bag.link) {
            bag.link = v.length > 70 ? v.substring(0, 70) + "…" : v;
          }
          continue;
        }
        if (/^[A-Za-z0-9+\/=]{40,}$/.test(v)) {
          continue;
        }
        if (bag.texts.length < 6) {
          bag.texts.push(k + "=" + v);
        }
      } else if (v && typeof v === "object") {
        pickTexts(v, depth + 1, bag);
      }
    }
  }

  // 小程序（tripAds.json）是固定高度广告位，清空后前端会露出默认占位图，需整个 seat 摘掉
  var isMini = false;
  if (typeof $request !== "undefined" && $request && $request.url) {
    isMini = $request.url.indexOf("tripAds.json") >= 0;
  }

  var raw = $response.body;
  var obj = null;
  try {
    obj = JSON.parse(raw);
  } catch (e) {
    console.log("[CTRIP-ADS] 响应不是 JSON，原样放行");
    $done({});
    return;
  }

  var removed = 0;
  var kept = [];
  var keptAds = [];
  var removedTpl = [];
  var seats = obj.seats;
  if (seats && seats.length) {
    for (var i = 0; i < seats.length; i++) {
      var ads = seats[i].ads;
      if (!ads || !ads.length) {
        continue;
      }
      var keep = [];
      for (var j = 0; j < ads.length; j++) {
        var cm = ads[j].creativeMaterial || {};
        var tpl = cm.templateType || "";
        if (tpl.indexOf("SPLASH") >= 0 || tpl.indexOf("POP_AD") >= 0 || tpl.indexOf("FEEDS_BANNER") >= 0 || tpl.indexOf("BANNER_ADS") >= 0 || tpl.indexOf("IMAGE_COMMON") >= 0) {
          removed = removed + 1;
          removedTpl.push(tpl);
        } else {
          keep.push(ads[j]);
          kept.push(tpl);
          keptAds.push(ads[j]);
        }
      }
      seats[i].ads = keep;
    }
  }

  if (removed > 0) {
    console.log("[CTRIP-ADS] 已清掉 " + removed + " 条（" + statOf(removedTpl) + "），保留 " + kept.length + " 条（" + statOf(kept) + "）");
    for (var n = 0; n < keptAds.length; n++) {
      var bag = { texts: [], link: "" };
      pickTexts(keptAds[n].creativeMaterial || {}, 0, bag);
      console.log("[CTRIP-ADS] 保留#" + (n + 1) + " " + kept[n] + " " + bag.texts.join(" | ") + (bag.link ? " -> " + bag.link : ""));
    }
    if (isMini) {
      var aliveSeats = [];
      for (var q = 0; q < seats.length; q++) {
        if (seats[q].ads && seats[q].ads.length) {
          aliveSeats.push(seats[q]);
        }
      }
      obj.seats = aliveSeats;
      console.log("[CTRIP-ADS] 小程序模式：空广告位已摘除，seats 剩 " + aliveSeats.length + " 组");
    }
    $done({ body: JSON.stringify(obj) });
    return;
  }

  console.log("[CTRIP-ADS] 本次无需清理，模板：" + statOf(kept));
  $done({});
})();
