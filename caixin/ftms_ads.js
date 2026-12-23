/*
 * 一汽丰田 / 丰享汇 App 去广告
 * 处理三个接口（按 URL 精确匹配）：
 *   1. /app-bff/v1/openScreenPicture/getUsingData     开屏广告 -> data 置 null
 *   2. /gmp/openapi/v3/rule_engine/get_popup_rule_list 弹窗规则 -> rule_list / rule_context 清空
 *   3. /gmp/openapi/v3/resource_space/getResourceSpaceDefaultMaterial 资源位素材 -> 清空
 * 其余接口原样返回，不动。
 */

var FTMS_PREFIX = "[FTMS-ADS] ";

function ftmsLog(msg) {
    console.log(FTMS_PREFIX + msg);
}

function ftmsMain() {
    var url = ($request && $request.url) || "";
    var raw = ($response && $response.body) || "";

    if (!raw) {
        ftmsLog("响应为空，原样返回：" + url);
        $done({});
        return;
    }

    var obj;
    try {
        obj = JSON.parse(raw);
    } catch (e) {
        ftmsLog("JSON 解析失败，原样返回：" + url);
        $done({});
        return;
    }

    var changed = false;

    if (url.indexOf("/openScreenPicture/getUsingData") >= 0) {
        if (obj.data) {
            obj.data = null;
            changed = true;
            ftmsLog("开屏广告已清空");
        }
    } else if (url.indexOf("/rule_engine/get_popup_rule_list") >= 0) {
        if (obj.data) {
            obj.data.rule_list = [];
            obj.data.rule_context = [];
            changed = true;
            ftmsLog("弹窗规则已清空");
        }
    } else if (url.indexOf("/resource_space/getResourceSpaceDefaultMaterial") >= 0) {
        if (obj.data) {
            obj.data.full_data = [];
            obj.data.diff_data = null;
            obj.data.update_type = 1;
            changed = true;
            ftmsLog("资源位素材已清空");
        }
    }

    if (!changed) {
        $done({});
        return;
    }

    $done({ body: JSON.stringify(obj) });
}

ftmsMain();
