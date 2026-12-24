// 超盒算NB（盒马NB）· 首页推荐流清空
// 匹配：POST https://acs.m.shyhhema.com/h5/mtop.wdk.fc.recommend.feeds.wchat/...
// 作用：把推荐商品卡清空，首页「推荐 · RECOMMEND」整块不再出商品，也不再翻页加载
// 只改响应，不动请求，不涉及 mtop 签名
(function () {
  var DEBUG = false;
  var TAG = "[HMNBREC]";

  function log(m) {
    if (DEBUG) console.log(TAG + " " + m);
  }

  try {
    var body = $response.body;
    if (!body) {
      log("响应为空，放行");
      $done({});
      return;
    }

    var obj = JSON.parse(body);
    var data = obj && obj.data;
    if (!data) {
      log("没有 data，放行");
      $done({});
      return;
    }

    var n = 0;
    if (Object.prototype.toString.call(data.feedsCards) === "[object Array]") {
      n = data.feedsCards.length;
      data.feedsCards = [];
    }
    data.hasMore = false;
    data.success = true;

    if (data.extInfo) {
      data.extInfo.totalSize = 0;
      data.extInfo.sectionTitle = "";
      data.extInfo.sectionSubTitle = "";
    }

    log("清空推荐卡 " + n + " 条");
    $done({ body: JSON.stringify(obj) });
  } catch (e) {
    log("解析失败，原样放行：" + e);
    $done({});
  }
})();
