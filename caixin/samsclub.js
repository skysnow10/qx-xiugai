/**
 * 山姆去广告 · 数据清理（按 QX $prefs 开关执行）
 * 逻辑源自 xingjiu29/SamsClub（SamsClub.js），改为按开关分项执行
 * 开关存于 $prefs 的 sams_ads_conf，由 samsclub-h5.js 注入的面板读写
 * 开关缺省为 true（开），设为 false 该项才放行原广告
 */
(function () {
  "use strict";

  var KEY = "sams_ads_conf";
  var CONF = {
    discover_ads: true,
    home_ads: true,
    home_rec: true,
    search: true,
    mine_rec: true,
    popups: true,
    cart_rec: true,
    nonmember: true
  };

  try {
    var saved = $prefs.valueForKey(KEY);
    if (saved) {
      var o = JSON.parse(saved);
      for (var k in o) {
        if (CONF.hasOwnProperty(k) && typeof o[k] === "boolean") {
          CONF[k] = o[k];
        }
      }
    }
  } catch (e) {}

  if (!$response || !$response.body) {
    $done({});
    return;
  }

  var root;
  try {
    root = JSON.parse($response.body);
  } catch (e) {
    $done({});
    return;
  }
  if (!root || typeof root !== "object") {
    $done({});
    return;
  }

  var url = ($request && $request.url) ? $request.url : "";
  var data = root.data;
  var changed = false;

  function hit(s) {
    return url.indexOf(s) >= 0;
  }
  function isObj(v) {
    return v && typeof v === "object" && Object.keys(v).length > 0;
  }
  function isAd(m) {
    if (!m) return false;
    var sign = m.moduleSign || "";
    if (sign === "imageAdsModule" || sign === "hotZoneModule" || sign === "rankTopModule" || sign === "adBannerModule") {
      return true;
    }
    var rcs = m.renderContents;
    if (Array.isArray(rcs)) {
      for (var i = 0; i < rcs.length; i++) {
        if (rcs[i] && rcs[i].pageModuleAdvertiserId) return true;
      }
    }
    return false;
  }
  function dropAds(list) {
    if (!Array.isArray(list)) return false;
    var next = [];
    var touched = false;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!isAd(m)) {
        next.push(m);
        continue;
      }
      touched = true;
      /* 全屏横幅类（热区入口）：保留模块骨架，只清内容，
         否则 App 端固定高度容器会留出一大块空白 */
      if ((m.moduleSign || "") === "hotZoneModule") {
        m.renderContents = [];
        if (m.moduleContent && typeof m.moduleContent === "object") {
          if ("fullScreenStatus" in m.moduleContent) m.moduleContent.fullScreenStatus = "";
          if ("moduleTitle" in m.moduleContent) m.moduleContent.moduleTitle = "";
        }
        next.push(m);
      }
    }
    if (!touched) return false;
    return next;
  }

  /* ---- 搜索页：热词 / 联想 / 榜单 ---- */
  if (CONF.search) {
    if (hit("searchTextConf/queryList") && Array.isArray(data) && data.length > 0) {
      root.data = [];
      changed = true;
    }
    if (hit("hotwordsStore/queryList") && Array.isArray(data) && data.length > 0) {
      root.data = [];
      changed = true;
    }
    if (hit("searchRankGroup/getOneGroup") && data && Array.isArray(data.moduleList) && data.moduleList.length > 0) {
      data.moduleList = [];
      changed = true;
    }
  }

  /* ---- 我的页：猜你喜欢 ---- */
  if (CONF.mine_rec && hit("getUserGoodsConfiguration")) {
    if (data && Array.isArray(data.goodsInfo) && data.goodsInfo.length > 0) {
      data.goodsInfo = [];
      changed = true;
    }
  }

  /* ---- 发现页：广告模块（图片广告 / 热区入口，均带广告主 ID） ---- */
  if (CONF.discover_ads && hit("batchGetDiscoverModuleData")) {
    if (data && Array.isArray(data.pageModuleVOList)) {
      var d1 = dropAds(data.pageModuleVOList);
      if (d1) {
        data.pageModuleVOList = d1;
        changed = true;
      }
    }
  }

  /* ---- 弹窗类 ---- */
  if (CONF.popups) {
    if (hit("sams-user/window/get") && isObj(data)) {
      root.data = null;
      changed = true;
    }
    if (
      hit("member_guide/pop_up") ||
      hit("membership/one_card_popup") ||
      hit("get_save_money_pop") ||
      hit("query_return_card_floating_window") ||
      hit("questionnaire/getPop")
    ) {
      if (isObj(data)) {
        root.data = null;
        changed = true;
      }
    }
  }

  /* ---- 非会员 / 广告组接口 ---- */
  if (CONF.nonmember) {
    if (
      hit("AdgroupData/queryNonmemberAd") ||
      hit("AdgroupData/queryAdgroup") ||
      hit("AdgroupData/queryGdRankModuleAd") ||
      hit("AdgroupData/queryGdFloatAdgroup") ||
      hit("giftCardAd/queryGiftCardAd")
    ) {
      if (isObj(data)) {
        root.data = null;
        changed = true;
      }
    }
  }

  /* ---- 购物车推荐位 ---- */
  if (CONF.cart_rec && hit("goods-sr-portal/cartRecommend")) {
    if (isObj(data)) {
      root.data = null;
      changed = true;
    }
  }

  /* ---- 首页：楼层广告 + 楼层内推荐商品 ---- */
  if (CONF.home_ads || CONF.home_rec) {
    if (hit("getPageModuleData") || hit("homePageRecommendByLocation")) {
      if (data && Array.isArray(data.pageModuleVOList)) {
        if (CONF.home_ads) {
          var d2 = dropAds(data.pageModuleVOList);
          if (d2) {
            data.pageModuleVOList = d2;
            changed = true;
          }
        }
        if (CONF.home_rec) {
          var list = data.pageModuleVOList;
          for (var i = 0; i < list.length; i++) {
            var m = list[i] || {};
            var rcs = m.renderContents;
            if (!Array.isArray(rcs) && m.renderContent) rcs = [m.renderContent];
            if (!Array.isArray(rcs)) continue;
            for (var r = 0; r < rcs.length; r++) {
              var rc = rcs[r] || {};
              if (Array.isArray(rc.originalItemList) && rc.originalItemList.length > 0) {
                rc.originalItemList = [];
                changed = true;
              }
              var cats = Array.isArray(rc.categories) ? rc.categories : null;
              if (!cats) continue;
              for (var j = 0; j < cats.length; j++) {
                var cc = cats[j] && cats[j].categoryContent;
                if (cc && Array.isArray(cc.originalItemList) && cc.originalItemList.length > 0) {
                  cc.originalItemList = [];
                  changed = true;
                }
              }
            }
          }
        }
      }
    }
  }

  if (changed && typeof console !== "undefined" && console.log) {
    console.log("[SAMS] cleaned " + url.split("?")[0]);
  }
  $done(changed ? { body: JSON.stringify(root) } : {});
})();
