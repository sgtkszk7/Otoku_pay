import {test} from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = name => fs.readFileSync(new URL("../"+name,import.meta.url),"utf8");
const data = JSON.parse(read("data.json"));
const script = read("index.html").match(/<script>([\s\S]+?)<\/script>/)[1];
function app(saved = {}) {
  const elements = new Map();
  const element = () => ({
    value:"", innerHTML:"", classList:{add(){},remove(){}}, addEventListener(){}, prepend(){},
    get outerHTML(){return '<a href="'+this.href+'">'+this.textContent+'</a>';}
  });
  const document = {
    querySelector(id){if(!elements.has(id)) elements.set(id,element()); return elements.get(id);},
    createElement:element, querySelectorAll:()=>[], addEventListener(){}
  };
  const ctx=vm.createContext({URL, document, data:structuredClone(data), location:{origin:"https://example.org"},
    localStorage:{getItem:()=>JSON.stringify(saved),setItem(){}},
    fetch:()=>new Promise(()=>{})});
  const run=code=>vm.runInContext(code,ctx);
  run(read("allocation.js")); run(script);
  run('loadData(data); restore(); const shop=id=>STORES.find(s=>s.id===id); const rows=id=>rank(shop(id));');
  return run;
}
test("store and review follow the displayed default and explicit point priority",()=>{
  const run=app({methods:["rakuten_card","paypay_card"],favs:["starbucks"]});
  assert.equal(run('rows("starbucks")[0].m.id'),"rakuten_card");
  assert.equal(run('suggest().unused.some(m=>m.id===rows("starbucks")[0].m.id)'),false);
  assert.equal(run('state.pointPrio=["PayPayポイント"]; rows("starbucks")[0].m.id'),"paypay_card");
  assert.equal(run('suggest().unused.some(m=>m.id==="paypay_card")'),false);
});
const STAR=500/(130*60)*100;  // スタバのStarを500円券で換算した％
test("charge reward requires a known pair and candidate wallet recalculates existing cards",()=>{
  const run=app({methods:["sbux_card","saison_pearl"],favs:["starbucks"],spend:{starbucks:10000}});
  assert.equal(run('rows("starbucks").find(r=>r.m.charge).rate'),STAR);
  assert.equal(run('amountLabel(rows("starbucks").find(r=>r.m.charge),1000)'),"Star 16個");
  assert.equal(run('state.methods=["sbux_card"]; METHODS.find(m=>m.id==="sbux_card").charge_rates={jcb_w:5.5}; suggest().out.find(o=>o.m.id==="jcb_w").yearly'),6600);
  assert.equal(run('state.charge.sbux_card="cash"; suggest().out.some(o=>o.yearly===6600)'),false);
});
test("month cap across stores, excess base rate, annual cap and alternative payment",()=>{
  const run=app({methods:["aeon_pay"],favs:["seven","lawson"],spend:{seven:20000,lawson:20000}});
  assert.equal(run("suggest().curMonthly"),400);
  assert.equal(run('state.methods.push("rakuten_card"); suggest().curMonthly'),500);
  assert.equal(run('state.methods=["aeon_pay"]; state.favs=["aeon"]; state.spend.aeon=40000; suggest().curMonthly'),500);
  assert.equal(run('state.methods=["saison_pearl"]; state.favs=["seven"]; state.spend.seven=40000; suggest().cur.total'),6900);
});
test("unknown and relative store points never produce absolute points or estimated yen",()=>{
  const run=app({methods:["paypay","rakuten_card"],favs:["joshin"]});
  assert.equal(run('rows("joshin")[0].m.id'),"cash");
  assert.equal(run('rows("joshin").find(r=>r.m.id==="paypay").kind'),"unknown");
  assert.equal(run('amountLabel(rows("joshin").find(r=>r.m.id==="rakuten_card"),1000)'),"");
  assert.equal(run("suggest().cur.entries.length"),0);
});
test("old method is migrated only for known variants and overrides do not leak",()=>{
  const run=app({methods:["smbc_nl"],usual:{seven:"smbc_nl:card_touch"},overrides:{smbc_nl:8}});
  assert.equal(run('usualOf(shop("seven"),rows("seven")).rate'),0.5);
  assert.equal(run('state.usual.seven="smbc_nl"; usualOf(shop("seven"),rows("seven"))'),null);
  assert.equal(run('state.usual.seven="smbc_nl:obsolete"; usualOf(shop("seven"),rows("seven"))'),null);
});
test("stored fields recover independently, source scheme checked on display",()=>{
  const run=app({methods:null,favs:["seven","removed"],pcs:["d"],spend:{seven:-10},pointPrio:{},ai:{empty:{}}});
  assert.equal(run("state.favs.join()"),"seven");
  assert.equal(run("state.pcs.join()"),"d");
  assert.equal(run('spendOf("seven")'),3000);
  assert.equal(run('restore(); renderList(); document.querySelector("#storeList").innerHTML.includes("セブン")'),true);
  assert.equal(run('sourceLink("mailto:help@example.org","案内")'),"");
  assert.match(run('rows("rakuten_ichiba").find(r=>r.m.id==="rakuten_card").src'),/event\.rakuten\.co\.jp/);
});
test("store conditions and benefit units affect both rank and review",()=>{
  const run=app({methods:["smbc_nl","paypay_card","cash"],pcs:["d","ponta"],favs:["lawson"]});
  assert.equal(run('bestPointCard(shop("lawson")).rate'),0.5);
  assert.equal(run('state.scenario.lawson="evening"; bestPointCard(shop("lawson")).rate'),1);
  assert.equal(run('state.scenario.starbucks="mobile"; rows("starbucks")[0].rate'),7);
  assert.equal(run('state.methods.push("sbux_card","rakuten_card"); rows("starbucks").map(r=>r.m.id).join()'),"smbc_nl,sbux_card,rakuten_card,paypay_card");
  assert.equal(run('rows("yahoo").find(r=>r.m.id==="paypay_card").rate'),2);
  assert.equal(run('state.scenario.yahoo="linked"; rows("yahoo").find(r=>r.m.id==="paypay_card").rate'),5);
  assert.equal(run('state.scenario.okstore="member_food"; amountLabel(rows("okstore")[0],1000)'),"約29円引き");
});
test("every saved store renders and a full wallet can be simulated",()=>{
  const run=app();
  assert.equal(run('state.methods=METHODS.map(m=>m.id); state.favs=STORES.map(s=>s.id); state.pcs=POINT_CARDS.map(p=>p.id); renderFavs(); renderList(); renderMethods(); Number.isFinite(suggest().cur.total)'),true);
});
test("dated online charge is used only until the documented end date",()=>{
  const run=app({methods:["jcb_w","sbux_card"],favs:["starbucks"],spend:{starbucks:10000}});
  assert.equal(run('rank(shop("starbucks"),activeMethods(),"2027-01-12")[0].rate'),10.5+STAR);
  assert.equal(run('rank(shop("starbucks"),activeMethods(),"2027-01-13").find(r=>r.m.charge).rate'),STAR);
  assert.equal(run('amountLabel(rank(shop("starbucks"),activeMethods(),"2027-01-12")[0],1000)'),"約105pt＋Star 16個");
  run('dateJST=()=>"2026-11-23"');
  const expected=23871*0.105+120000*STAR/100;
  assert.ok(Math.abs(run('simulate(activeMethods(),[shop("starbucks")]).total')-expected)<0.001);
});

test("Rakuten Ichiba adds weekday and 5/0-day bonuses only on those dates and not in the review",()=>{
  const run=app({methods:["rakuten_card","rakuten_premium"]});
  const r=(id,d)=>run(`rank(shop("rakuten_ichiba"),activeMethods(),"${d}").find(x=>x.m.id==="${id}").rate`);
  assert.equal(r("rakuten_premium","2026-11-23"),3);   // 月曜
  assert.equal(r("rakuten_premium","2026-11-26"),4);   // 木曜
  assert.equal(r("rakuten_card","2026-11-26"),3);
  assert.equal(r("rakuten_card","2026-11-30"),4);      // 30日
  assert.equal(r("rakuten_premium","2026-12-10"),5);   // 木曜かつ10日
  assert.equal(run('rank(shop("rakuten_ichiba"),activeMethods(),"2026-12-10",true).find(x=>x.m.id==="rakuten_premium").rate'),3);
});

test("scheduled base-rate changes and store point-up days apply only from their dates",()=>{
  const run=app({methods:["dcard","waon","aeon_card"]});
  const r=(s,id,d)=>run(`rank(shop("${s}"),activeMethods(),"${d}").find(x=>x.m.id==="${id}").rate`);
  const b=d=>run(`rank(null,activeMethods(),"${d}").find(x=>x.m.id==="dcard").rate`);
  assert.equal(b("2026-12-31"),1);
  assert.equal(b("2027-01-03"),1); assert.equal(b("2027-01-04"),0.5);
  assert.equal(r("mybasket","waon","2026-12-02"),1);     // 通常のイオンカードではチャージ分を自動で足さない
  assert.equal(r("mybasket","waon","2026-12-20"),2.5);
  run('state.charge.waon="aeon_card:cond"');              // イオンカードセレクトのオートチャージを選んだ場合
  assert.equal(r("mybasket","waon","2026-12-02"),1.5);
  assert.equal(r("mybasket","waon","2026-12-20"),3);
  assert.equal(r("mybasket","aeon_card","2026-12-15"),1);
  assert.equal(r("mybasket","aeon_card","2026-12-30"),2.5);
});

test("inline max-rate labels do not repeat the headline rate",()=>{
  const run=app({methods:["seven_plus"]});
  const parts=JSON.parse(run('JSON.stringify(rank(shop("seven"),activeMethods(),"2026-12-17").find(x=>x.m.id==="seven_plus").parts.map(p=>p.t))'));
  assert.ok(parts.includes("7iD登録が条件・セブン銀行引落で最大11.0%"));
  assert.ok(!parts.some(t=>t.includes("最低")));
});

test("Yakiniku King: caution-only rules keep personal rates, list notes and campaign source show",()=>{
  const run=app({methods:["smbc_nl","saison_pearl","paypay","rakuten_pay","aeon_pay","edy"],overrides:{rakuten_pay:1.0,smbc_nl:1.2}});
  const rows=d=>JSON.parse(run(`JSON.stringify(rank(shop("yakiniku_king"),activeMethods(),"${d}").map(x=>({id:x.m.id,rate:x.rate,unsure:x.unsure,listNote:x.listNote,campaignSrc:x.campaignSrc,parts:x.parts.map(p=>p.t),notes:x.notes})))`));
  const cur=rows("2026-12-19"), after=rows("2026-12-26");
  const get=(l,id)=>l.find(x=>x.id===id);
  assert.equal(get(cur,"aeon_pay"),undefined);
  assert.equal(get(cur,"edy").unsure,true);                 // 使えるか未確認として表示
  assert.equal(get(cur,"rakuten_pay").rate,1.0);            // 手動の1.0%を店舗ルールで上書きしない
  assert.equal(get(cur,"smbc_nl").rate,1.2);
  assert.ok(get(cur,"smbc_nl").parts.includes("タッチ決済の記載なし（カード払い）"));
  assert.equal(get(cur,"saison_pearl").rate,2);
  assert.equal(get(cur,"saison_pearl").listNote,"QUICPay対応店のみ");
  assert.ok(get(cur,"paypay").parts.includes("PayPayクーポンあり（12/25まで）"));
  assert.equal(get(cur,"paypay").campaignSrc,"https://www.yakiniku-king.jp/news/6920/");
  assert.equal(get(cur,"paypay").rate,get(after,"paypay").rate);
  assert.ok(!get(after,"paypay").parts.some(t=>t.includes("クーポン")));
  assert.equal(get(after,"paypay").campaignSrc,"");
  run('state.overrides={}; state.favs=["yakiniku_king"]; renderList()');
  assert.ok(run('document.querySelector("#storeList").innerHTML').includes("セゾンパール <b>2.0%</b><small class=\"srow-note\">（QUICPay対応店のみ）</small>"));
});

test("Review estimate notes store-limited methods, and a manual rate replaces the default rate's condition",()=>{
  const run=app({methods:["saison_pearl"],favs:["yakiniku_king"],spend:{yakiniku_king:10000}});
  assert.equal(run('suggest().cur.total'),2400);
  assert.equal(run('JSON.stringify(suggest().cur.caveats.map(c=>c.text))'),
    JSON.stringify(["焼肉きんぐのセゾンパールは、QUICPay対応店で払う場合の試算です（非対応店ではカード払い0.5%）。"]));
  run('renderSuggest()');
  assert.ok(run('document.querySelector("#suggest").innerHTML').includes("※ 焼肉きんぐのセゾンパールは、QUICPay対応店で払う場合"));
  const r2=app({methods:["rakuten_pay"],overrides:{rakuten_pay:"1.0"}});
  assert.equal(r2('rows("yakiniku_king").find(x=>x.m.id==="rakuten_pay").listNote'),"自分の設定");
  const r3=app({methods:["rakuten_pay"]});
  assert.equal(r3('rows("yakiniku_king").find(x=>x.m.id==="rakuten_pay").listNote'),"条件達成時");
  const r4=app({methods:["saison_pearl"],overrides:{saison_pearl:"1.0"}});
  assert.equal(r4('rows("yakiniku_king")[0].listNote'),"QUICPay対応店のみ");   // 店舗の注意は手動設定でも残す
});

test("Favourite store estimate shows the store-limited condition too",()=>{
  const run=app({methods:["saison_pearl"],favs:["yakiniku_king"],spend:{yakiniku_king:10000},usual:{yakiniku_king:"saison_pearl:card"}});
  const html=run('favLines(STORES.find(s=>s.id==="yakiniku_king"))');
  assert.ok(html.includes("（QUICPay対応店のみ）"));
  assert.ok(html.includes("いつもの払い方から +約150円分"));
  assert.ok(html.includes("※ セゾンパールは、QUICPay対応店で払う場合の試算です（非対応店ではカード払い0.5%）。"));
});

test("Karaoke chains: d point card only at Big Echo, AEON Pay excluded, touch caveat at Karaoke-kan",()=>{
  const run=app({methods:["rakuten_card","smbc_nl","saison_pearl","aeon_pay","waon","nanaco","dbarai"],pcs:["d"]});
  const rows=id=>JSON.parse(run(`JSON.stringify(rank(shop("${id}"),activeMethods(),"2026-12-26").map(x=>({id:x.m.id,rate:x.rate,unsure:!!x.unsure,parts:x.parts.map(p=>p.t)})))`));
  const be=rows("big_echo"), mn=rows("manekineko"), kk=rows("karaokekan");
  const get=(l,id)=>l.find(x=>x.id===id);
  for (const l of [be,mn,kk]) assert.equal(get(l,"aeon_pay"),undefined);
  assert.equal(get(be,"rakuten_card").rate,1.5);            // 楽天カード1% + dポイント提示0.5%
  assert.equal(get(mn,"rakuten_card").rate,1);
  assert.equal(get(be,"waon"),undefined);                    // 公式の支払い方法一覧になし
  assert.equal(get(mn,"waon").unsure,false);
  assert.equal(get(be,"saison_pearl").rate,2.5);
  assert.ok(get(kk,"smbc_nl").parts.includes("タッチ決済の記載なし（カード払い）"));
  assert.ok(!get(mn,"smbc_nl").parts.some(t=>t.includes("タッチ")));
  assert.ok(run('CAT_ORDER.indexOf("カラオケ")')>0);
});

test("Points are floored per component, conditional WAON charge only when chosen",()=>{
  const run=app({methods:["edy","waon","aeon_card"],pcs:["d"]});
  const row=(st,id)=>`rank(shop("${st}"),activeMethods(),"2026-12-26").find(r=>r.m.id==="${id}")`;
  assert.equal(run(`amountLabel(${row("big_echo","edy")},1100)`),"約10pt");   // Edy 5pt + dポイント提示 5pt
  assert.equal(run(`${row("manekineko","waon")}.rate`),0.5);
  assert.ok(run(`${row("manekineko","waon")}.notes.some(t=>t.includes("イオンカードセレクトのオートチャージの場合だけ"))`));
  run('state.charge.waon="aeon_card"');                   // 以前の版で保存した値は条件を確かめていないので「自動」扱い
  assert.equal(run(`${row("manekineko","waon")}.rate`),0.5);
  run('state.charge.waon="aeon_card:cond"');
  assert.equal(run(`${row("manekineko","waon")}.rate`),1);
  assert.ok(run(`${row("manekineko","waon")}.parts.some(p=>p.t.includes("イオンカードセレクトのオートチャージ"))`));
});

test("AI result rows also floor points per component",()=>{
  const run=app({methods:["edy"],pcs:["d"]});
  const res={found:true,store_name:"テスト",methods:[{id:"edy",usable:"yes",rate:null}],point_cards:["d"],sources:[]};
  assert.equal(run(`amountLabel(rankAI(${JSON.stringify(res)})[0],1100)`),"約10pt");
});

test("PRONTO: point cards, PRONTO Money bonus variants, store-limited caveats",()=>{
  const run=app({methods:["rakuten_pay","pronto_money","saison_pearl","smbc_nl","aeon_pay","waon"],pcs:["rakuten","d"]});
  const rows=JSON.parse(run(`JSON.stringify(rank(shop("pronto"),activeMethods(),"2026-12-26").map(x=>({id:x.m.id,rate:x.rate,how:x.how,listNote:x.listNote,parts:x.parts.map(p=>p.t)})))`));
  const get=id=>rows.find(x=>x.id===id);
  assert.equal(get("aeon_pay"),undefined);
  assert.equal(get("waon"),undefined);
  assert.equal(rows[0].id,"pronto_money");
  assert.ok(Math.abs(get("pronto_money").rate-7.04206)<1e-9);  // 700÷10,700≒6.542% + ポイントカード提示0.5%
  assert.ok(get("pronto_money").how[0].startsWith("1万円以上ずつチャージした残高"));
  assert.equal(get("rakuten_pay").rate,2);
  assert.equal(get("saison_pearl").listNote,"QUICPay対応店のみ");
  assert.ok(get("smbc_nl").parts.includes("タッチ決済は未確認"));
  assert.equal(run('usableAt(METHODS.find(m=>m.id==="pronto_money"), shop("doutor"))'),false);
});

test("PRONTO amounts: tax-excluded point card units, bonus money shown as yen, caveats per method",()=>{
  const run=app({methods:["cash","pronto_money","smbc_nl","paypay"],pcs:["rakuten"]});
  const row=id=>`rank(shop("pronto"),activeMethods(),"2026-12-26").find(r=>r.m.id==="${id}")`;
  assert.equal(run(`amountLabel(${row("cash")},200)`),"約0pt");          // 税抜181円 → 提示分0pt
  assert.equal(run(`amountLabel(${row("cash")},220)`),"約1pt");          // 税抜200円 → 1pt
  assert.equal(run(`amountLabel(${row("pronto_money")},10700)`),"ボーナス約700円分＋約48pt");  // 税抜9,727円 → 48pt
  assert.ok(run(`${row("smbc_nl")}.parts.some(p=>p.t==="クレジットは記載のある店舗のみ")`));
  assert.ok(run(`${row("paypay")}.parts.some(p=>p.t==="一部店舗は対象外")`));
  assert.ok(run(`${row("pronto_money")}.parts.some(p=>p.t==="尾張一宮駅店は対象外")`));
  const r2=app({methods:["pronto_money"],pcs:[]});
  assert.equal(r2(`amountLabel(rank(shop("pronto"),activeMethods(),"2026-12-26")[0],10700)`),"ボーナス約700円分");
});

test("Clothing: しまむら/GU/ワークマン availability, ワークマン card-only, MUJI also in 衣料品",()=>{
  const run=app({methods:["smbc_nl","saison_pearl","paypay","rakuten_pay","aeon_pay","suica","waon","rakuten_card"]});
  const rows=id=>JSON.parse(run(`JSON.stringify(rank(shop("${id}"),activeMethods(),"2026-12-27").map(x=>({id:x.m.id,rate:x.rate,how:x.how,parts:x.parts.map(p=>p.t)})))`));
  const get=(l,id)=>l.find(x=>x.id===id);
  const sh=rows("shimamura"), gu=rows("gu"), wm=rows("workman");
  for (const l of [sh,gu,wm]) assert.equal(get(l,"aeon_pay"),undefined);
  assert.equal(get(sh,"saison_pearl").rate,2);
  assert.ok(get(gu,"paypay").parts.includes("テナント・駅ビル店は対象外の場合あり"));
  assert.ok(get(gu,"rakuten_pay").parts.includes("一部店舗は対象外"));
  for (const id of ["paypay","rakuten_pay","suica","waon"]) assert.equal(get(wm,id),undefined);
  assert.equal(get(wm,"saison_pearl").rate,0.5);
  assert.ok(get(wm,"saison_pearl").how[0].includes("カード本体"));
  assert.equal(get(wm,"smbc_nl").rate,0.5);
  assert.ok(!get(wm,"smbc_nl").how[0].includes("スマホ"));
  assert.equal(wm[0].id,"rakuten_card");
  assert.ok(run('inCat(shop("muji"),"衣料品") && inCat(shop("muji"),"生活雑貨")'));
  assert.ok(run('allCats().filter(c=>c==="衣料品").length===1'));
});

test("Workman: card insertion wording, unusable variants hidden; dcard base change in yearly estimate; search normalization",()=>{
  const run=app({methods:["smbc_nl","saison_pearl","dcard","rakuten_gold"],favs:["workman"],spend:{workman:10000}});
  const row=id=>`rank(shop("workman"),activeMethods(),"2026-12-27").find(r=>r.m.id==="${id}")`;
  assert.equal(run(`${row("smbc_nl")}.how[0]`),"カード本体で払う");
  assert.equal(run(`${row("saison_pearl")}.how[0]`),"カード本体で払う");
  assert.equal(run(`${row("smbc_nl")}.kindLabel`),"クレカ（カード本体で払う）");
  const opts=JSON.parse(run(`JSON.stringify(usualOptions(shop("workman"),rank(shop("workman"))).map(o=>o.value))`));
  assert.ok(!opts.includes("smbc_nl:phone") && !opts.includes("saison_pearl:quicpay"));
  assert.ok(opts.includes("smbc_nl:card"));
  // dカード：2027年1月4日から0.5%（公式で正式決定）→ 月1万円で 12月100 + 1月(3日分1%・28日分0.5%)約55 + 50×10 ≈ 655
  const r2=app({methods:["dcard"],favs:["workman"],spend:{workman:10000}});
  r2('dateJST=()=>"2026-12-27"');
  assert.equal(r2(`Math.round(simulate(activeMethods(),[shop("workman")]).total)`),655);
  const r3=app({methods:["rakuten_card"]});
  assert.equal(r3('findStore("ＧＵ")?.id'),"gu");
  assert.notEqual(r3('findStore("GUNZE")?.id'),"gu");
  assert.equal(r3('matchStores("GUNZE").some(s=>s.id==="gu")'),false);
  assert.equal(r3('findStore("GU 渋谷店")?.id'),"gu");
  assert.equal(r3('findStore("OKストア渋谷")?.id'),"okstore");
});

test("Rakuten Pay: stores excluded from its points show 0%, partly excluded stores show a caveat",()=>{
  const run=app({methods:["rakuten_pay","rakuten_card"]});
  run('dateJST=()=>"2026-12-27"');
  for (const id of ["mcd","gusto","kfc","jonathan","okstore","gu","uniqlo"]){
    assert.equal(run(`rank(shop("${id}")).find(r=>r.m.id==="rakuten_pay").rate`),0, id);
    assert.ok(run(`rank(shop("${id}")).find(r=>r.m.id==="rakuten_card").rate`)>=1, id);
  }
  assert.ok(run('JSON.stringify(shop("starbucks").caveats)').includes("ポイント対象外"));
  assert.equal(run(`rank(shop("starbucks")).find(r=>r.m.id==="rakuten_pay").rate`),1.5);
});
