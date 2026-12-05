/* 录屏模式的打码：只在显示这一层做，数据不动。纯函数，网页和离线测试（node）都能用。 */
(function (root) {
  'use strict';
  var ALPHA = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';   // 去掉了容易看混的 0 O 1 I

  /* 同一个昵称永远得到同一个 4 位代号 */
  function code(name) {
    var h = 2166136261;
    var s = String(name == null ? '' : name);
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    h >>>= 0;
    var out = '';
    for (var k = 0; k < 4; k++) {
      out += ALPHA[h % 32];
      h = Math.floor(h / 32);
    }
    return out;
  }

  /* 评论者的昵称 → 「用户·XXXX」。自己的昵称不变；空昵称还是空。 */
  function nick(name, me) {
    var s = String(name == null ? '' : name);
    if (!s || (me && s === me)) return s;
    return '用户·' + code(s);
  }

  /* 评论正文里 @某人 也是昵称，一并换掉（@自己 不换） */
  function text(t, me) {
    return String(t == null ? '' : t).replace(/@([^\s:：@]+)/g, function (m, name) {
      return me && name === me ? m : '@' + nick(name, me);
    });
  }

  var api = { code: code, nick: nick, text: text };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.DyMask = api;
})(typeof window !== 'undefined' ? window : this);
