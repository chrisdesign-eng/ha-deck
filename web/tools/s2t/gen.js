// read text on stdin, print {chars, phrases} JSON for 简→繁 (tw)
const O = require('opencc-js'); const conv = O.Converter({ from:'cn', to:'tw' });
let src = ''; process.stdin.on('data', d => src += d); process.stdin.on('end', () => {
  const chars = {}, phrases = {};
  // character map: every CJK character in the page plus the 3500 most common ones would be ideal;
  // the page text plus common device-name characters is enough here
  const extra = '灯开关窗帘空调电视门锁卧室客厅厨房书房阳台卫生间餐厅走廊玄关儿童车库花园地下楼层主次大小上下左右前后东西南北热水器扫地机加湿净化新风插座风扇温度湿度传感器摄像头门铃人体漏水烟雾燃气亮暗打关闭暂停播放音量';
  for (const ch of new Set([...src, ...extra].filter(c => /[\u4e00-\u9fff]/.test(c)))){ const t = conv(ch); if (t!==ch) chars[ch] = t; }
  const charwise = s => [...s].map(c => chars[c] || c).join('');
  for (const run of new Set(src.match(/[\u4e00-\u9fff]{2,}/g) || [])){
    const t = conv(run);
    if (t!==charwise(run)){
      // keep the shortest sub-phrases that differ, so they can be reused in other strings
      for (let len = 2; len <= Math.min(4, run.length); len++) for (let i = 0; i + len <= run.length; i++){
        const sub = run.slice(i, i + len), ts = conv(sub);
        if (ts!==charwise(sub) && t.includes(ts)) phrases[sub] = ts;
      }
    }
  }
  // drop phrases already covered by a shorter phrase
  for (const p of Object.keys(phrases)) for (const q of Object.keys(phrases)) if (q!==p && p.includes(q) && phrases[p]===p.replace(q, phrases[q]).split('').map(c => chars[c] || c).join('')) { delete phrases[p]; break; }
  process.stdout.write(JSON.stringify({ chars, phrases }));
});
