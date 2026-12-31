/***********************************************
 * 特来电 微信小程序 · 首页 CMS 广告位清理（QuantumultX）
 * 2026-12-31
 *
 * 管的两个接口（都在 sg.teld.cn，POST /api/invoke?SID=xxx，响应是明文 JSON）：
 *   CMS-GetMPBannerByType-V0500  首页顶部通栏轮播 banner
 *   CMS-GetMpAdList              弹窗 / 插屏 / 多个广告位一次性下发（TypeSmallAPP 1,2,6,7,8）
 *
 * 关键：返回的必须是合法 JSON，否则小程序本地缓存不会更新，
 *       旧的广告数据会继续从缓存里弹出来（2026-12-31 踩过这个坑）。
 ***********************************************/
var EN = {
    banner: true,
    adList: true,
    // adList 里按标题保留的条目，想全清就改成 []
    keepTitleWords: ["通知", "公告", "安全"],
    debug: true
};

function log(s) {
    if (EN.debug) console.log("[TELD-CMS] " + s);
}

function safeParse(s) {
    try {
        return JSON.parse(s);
    } catch (e) {
        return null;
    }
}

function matchKeep(title) {
    var t = String(title || "");
    for (var i = 0; i < EN.keepTitleWords.length; i++) {
        if (t.indexOf(EN.keepTitleWords[i]) >= 0) return true;
    }
    return false;
}

function handle(url, body) {
    var isBanner = url.indexOf("CMS-GetMPBannerByType") >= 0;
    var isAdList = url.indexOf("CMS-GetMpAdList") >= 0;
    if (!isBanner && !isAdList) {
        log("未知接口，放行");
        return null;
    }
    var obj = safeParse(body);
    if (!obj || typeof obj !== "object") {
        log("响应不是 JSON，原样放行");
        return null;
    }
    if (!Array.isArray(obj.data)) {
        log("data 不是数组，原样放行");
        return null;
    }
    var before = obj.data.length;
    if (isBanner) {
        if (!EN.banner) { log("banner 开关关闭，放行"); return null; }
        if (before === 0) { log("banner 本来就空，放行"); return null; }
        obj.data = [];
        log("首页轮播已清 " + before + " 条");
        return JSON.stringify(obj);
    }
    if (!EN.adList) { log("adList 开关关闭，放行"); return null; }
    if (before === 0) { log("弹窗本来就空，放行"); return null; }
    var kept = [];
    for (var i = 0; i < obj.data.length; i++) {
        if (matchKeep(obj.data[i] && obj.data[i].Title)) kept.push(obj.data[i]);
    }
    obj.data = kept;
    log("弹窗/插屏已清 " + (before - kept.length) + " 条，保留 " + kept.length + " 条");
    return JSON.stringify(obj);
}

var outBody = handle($request.url, $response.body);
if (outBody === null) {
    $done({});
} else {
    $done({ body: outBody });
}
