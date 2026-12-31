/**
 * 特来电 · 微信小程序（新商城）去广告
 * 作者：skysnow10
 * 更新：2026-12-31
 *
 * 覆盖位置：
 *   1) 首页红包弹窗（newGiftBag 组件，data-v-34b726b6，素材 resource.teld.cn/teldimage/107/*）
 *      —— 新人礼券、一键关注领券，签到后也可能弹；接口 Mall-Coupon-GetNewUserRecommendAvailableCoupon
 *   2) 首页顶部轮播 banner（PageType=1），接口 Mall-Banner-GetPageTypeBanners
 *      —— 同一 URL 还兼 PageType=5 店铺介绍图，按 PageType / JumpTo 判定只清轮播
 *
 * 不进范围：
 *   - Mall-Shop-HomePageShopCategory 批量接口（里面带的是 PageType=5 店铺介绍图，保留）
 *   - 商品流、秒杀/拼团活动区、直播入口
 *
 * 开关：把下面 EN 里对应项改 false 即恢复原样。
 */

var EN = {
    popup: true,          // 红包 / 领券弹窗
    banner: true,         // 首页顶部轮播
    bannerFallback: true, // 响应条目既无 PageType 也无 JumpTo 时，整体清空（保证去得掉）
    debug: true           // 打印 [TELD-ADS] 日志
};

var TAG = "[TELD-ADS]";

function log(msg) {
    if (EN.debug) console.log(TAG + " " + msg);
}

function isArr(v) {
    return Object.prototype.toString.call(v) === "[object Array]";
}

function isObj(v) {
    return Object.prototype.toString.call(v) === "[object Object]";
}

function parseJson(body) {
    try {
        var obj = JSON.parse(body);
        return isObj(obj) ? obj : null;
    } catch (e) {
        return null;
    }
}

// 1) 弹窗：把 data 清空，前端 data.length>0 才 show=true
function clearPopup(obj) {
    if (!isArr(obj.data)) {
        log("弹窗 response.data 不是数组，放行");
        return 0;
    }
    var n = obj.data.length;
    if (n === 0) {
        log("弹窗本来就没活动，放行");
        return 0;
    }
    var sid = "";
    if (isObj(obj.data[0]) && obj.data[0].SID) sid = obj.data[0].SID;
    obj.data = [];
    log("弹窗已清（" + n + " 条" + (sid ? "，活动 " + sid : "") + "）");
    return n;
}

// 2) 轮播：只删 PageType=1 的条目，PageType=5 店铺介绍图保留
function clearCarousel(obj) {
    if (!isArr(obj.data)) {
        log("banner response.data 不是数组，放行");
        return 0;
    }
    var list = obj.data;
    if (list.length === 0) {
        log("banner 本来就没图，放行");
        return 0;
    }

    var hasPageType = false;
    var hasJump = false;
    var i;
    for (i = 0; i < list.length; i++) {
        if (isObj(list[i]) && list[i].PageType !== undefined) hasPageType = true;
        if (isObj(list[i]) && list[i].JumpTo !== undefined) hasJump = true;
    }

    var kill = [];
    var by = "";

    if (hasPageType) {
        by = "PageType=1";
        for (i = 0; i < list.length; i++) {
            if (isObj(list[i]) && String(list[i].PageType) === "1") kill.push(list[i]);
        }
    } else if (hasJump) {
        // 轮播项带点击跳转，店铺介绍图没有；出现 JumpTo 说明这一批是轮播
        by = "JumpTo";
        kill = list.slice(0);
    } else if (EN.bannerFallback) {
        by = "兜底全清";
        kill = list.slice(0);
    } else {
        log("banner 判不出 PageType，bannerFallback 已关，放行");
        return 0;
    }

    if (kill.length === 0) {
        log("banner 这批没有轮播项，保留（" + list.length + " 条）");
        return 0;
    }

    var kept = [];
    for (i = 0; i < list.length; i++) {
        if (kill.indexOf(list[i]) < 0) kept.push(list[i]);
    }
    obj.data = kept;
    log("首页轮播已清（" + kill.length + " 条，依据 " + by + "，余 " + kept.length + " 条）");
    return kill.length;
}

function rewrite(url, body) {
    if (!body || typeof body !== "string") return body;
    var u = String(url || "");

    if (EN.popup && u.indexOf("SID=Mall-Coupon-GetNewUserRecommendAvailableCoupon") >= 0) {
        var a = parseJson(body);
        if (!a) {
            log("弹窗响应不是合法 JSON，放行");
            return body;
        }
        if (clearPopup(a) > 0) return JSON.stringify(a);
        return body;
    }

    if (EN.banner && u.indexOf("SID=Mall-Banner-GetPageTypeBanners") >= 0) {
        var b = parseJson(body);
        if (!b) {
            log("banner 响应不是合法 JSON，放行");
            return body;
        }
        if (clearCarousel(b) > 0) return JSON.stringify(b);
        return body;
    }

    return body;
}

if (typeof module !== "undefined" && module.exports) {
    module.exports = { rewrite: rewrite, EN: EN };
} else {
    $done({ body: rewrite($request.url, $response.body) });
}
