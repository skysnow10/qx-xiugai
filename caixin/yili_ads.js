/*
 * 活力伊利（微信「伊利之家」小程序）去广告
 * 覆盖：① 开屏广告（getGlobalConfig?configCode=splash_ad）
 *       ② 购物车「猜你喜欢」推荐位（decorate/template/online/info，只处理 type=4）
 * 用法：caixin.conf 里两条 script-response-body，均指向本文件
 * 日志前缀：[YILI-ADS]
 */
var YILI_TAG = "[YILI-ADS]";

function yiliLog(msg) {
    console.log(YILI_TAG + " " + msg);
}

function yiliParse(s) {
    try { return JSON.parse(s); } catch (e) { return null; }
}

/* ---- 开屏：data.configValue 是字符串套 JSON，需要二次解析 ---- */
function yiliSplash() {
    var body = String(($response && $response.body) || "");
    var obj = yiliParse(body);
    if (!obj || !obj.data || typeof obj.data !== "object") {
        yiliLog("开屏响应结构异常，原样放行");
        $done({});
        return;
    }
    var rawCfg = obj.data.configValue;
    var cfg = typeof rawCfg === "string" ? yiliParse(rawCfg) : rawCfg;
    if (!cfg || typeof cfg !== "object") {
        yiliLog("configValue 解析失败，原样放行");
        $done({});
        return;
    }
    var oldFlag = String(cfg.showOpenPage);
    var oldImg = String(cfg.imageUrl || "");
    cfg.showOpenPage = false;
    cfg.imageUrl = "";
    obj.data.configValue = JSON.stringify(cfg);
    yiliLog("开屏已关闭：showOpenPage " + oldFlag + " → false，素材 " + (oldImg ? oldImg.split("/").pop() : "空") + " 已清空");
    $done({ body: JSON.stringify(obj) });
}

/* ---- 购物车：只动 type=4，删商品网格 + 前面的标题条 ---- */
function yiliDecorate() {
    var body = String(($response && $response.body) || "");
    var obj = yiliParse(body);
    if (!obj || !obj.data || typeof obj.data !== "object") {
        yiliLog("装修响应结构异常，原样放行");
        $done({});
        return;
    }
    if (Number(obj.data.type) !== 4) {
        $done({});
        return;
    }
    var rawContent = obj.data.content;
    var content = typeof rawContent === "string" ? yiliParse(rawContent) : rawContent;
    if (!content || !content.page || !content.page.length) {
        yiliLog("type=4 内容异常，原样放行");
        $done({});
        return;
    }
    var page = content.page;
    var before = page.length;
    var idx = -1;
    var i;
    for (i = 0; i < page.length; i++) {
        var it = page[i] || {};
        if (it.type === "product" && String(it.name || "") === "猜你喜欢") {
            idx = i;
            break;
        }
    }
    if (idx < 0) {
        yiliLog("type=4 未找到「猜你喜欢」，原样放行");
        $done({});
        return;
    }
    page.splice(idx, 1);
    var removed = 1;
    var prev = page[idx - 1];
    if (prev && prev.type === "image") {
        var arr = prev.imgarr || [];
        var img = (arr[0] && arr[0].img) || "";
        if (img) {
            page.splice(idx - 1, 1);
            removed++;
        }
    }
    content.page = page;
    obj.data.content = typeof rawContent === "string" ? JSON.stringify(content) : content;
    yiliLog("购物车猜你喜欢已移除（组件 " + removed + " 个，page " + before + " → " + page.length + "）");
    $done({ body: JSON.stringify(obj) });
}

(function yiliMain() {
    try {
        var url = String(($request && $request.url) || "");
        if (url.indexOf("configCode=splash_ad") > -1) {
            yiliSplash();
        } else if (url.indexOf("/configuration/decorate/template/online/info") > -1) {
            yiliDecorate();
        } else {
            $done({});
        }
    } catch (e) {
        yiliLog("异常：" + String((e && e.message) || e));
        $done({});
    }
})();
