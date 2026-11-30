/* Hunt Hero — app logic. No accounts, no server: everything personal stays on this phone. */
"use strict";

/* ---------- small helpers ---------- */
const $ = id => document.getElementById(id);
function el(tag, cls, text){ const e = document.createElement(tag); if(cls) e.className = cls; if(text != null) e.textContent = text; return e; }
function load(k, d){ try{ const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; }catch(e){ return d; } }
function save(k, v){ try{ localStorage.setItem(k, JSON.stringify(v)); }catch(e){} }
const pad = n => String(n).padStart(2, "0");
const isoDay = d => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseDay = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m-1, d, 12); };
const fmtT = d => d.toLocaleTimeString([], {hour:"numeric", minute:"2-digit"});
const fmtD = s => parseDay(s).toLocaleDateString([], {month:"short", day:"numeric"});
const fmtDY = s => parseDay(s).toLocaleDateString([], {month:"short", day:"numeric", year:"numeric"});
function dur(ms){ const m = Math.max(0, Math.round(ms/60000)); return m < 60 ? `${m} min` : `${Math.floor(m/60)} h ${m%60} min`; }
const daysBetween = (a, b) => Math.round((parseDay(b) - parseDay(a))/864e5);
function toast(msg){ const t = $("toast"); t.textContent = msg; t.hidden = false; clearTimeout(t._h); t._h = setTimeout(() => t.hidden = true, 2600); }
async function getJSON(url, ms = 12000){
  const ac = new AbortController(), t = setTimeout(() => ac.abort(), ms);
  try{ const r = await fetch(url, {signal: ac.signal, headers: {Accept: "application/geo+json, application/json"}}); if(!r.ok) throw new Error("HTTP "+r.status); return await r.json(); }
  finally{ clearTimeout(t); }
}
const SP = Object.fromEntries(SPECIES.map(s => [s.id, s]));

/* ---------- settings ---------- */
const DEFAULT = {county: "Buncombe", lat: 35.5951, lon: -82.5515, gps: false, hunter: ""};
const S = Object.assign({}, DEFAULT, load("hh_settings", {}));
function saveSettings(){ save("hh_settings", S); $("whereLabel").textContent = S.county + " Co." + (S.gps ? "" : " · default spot"); }

/* ---------- sun & moon ---------- */
const RAD = Math.PI/180, DAYMS = 864e5, J1970 = 2440588, J2000 = 2451545, OBL = RAD*23.4397;
const toDays = d => d.valueOf()/DAYMS - 0.5 + J1970 - J2000;
const fromJ = j => new Date((j + 0.5 - J1970)*DAYMS);
function sunTimes(date, lat, lon){
  const lw = RAD*-lon, phi = RAD*lat, d = toDays(date);
  const n = Math.round(d - 0.0009 - lw/(2*Math.PI));
  const ds = 0.0009 + lw/(2*Math.PI) + n;
  const M = RAD*(357.5291 + 0.98560028*ds);
  const C = RAD*(1.9148*Math.sin(M) + 0.02*Math.sin(2*M) + 0.0003*Math.sin(3*M));
  const L = M + C + RAD*102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(OBL)*Math.sin(L));
  const Jnoon = J2000 + ds + 0.0053*Math.sin(M) - 0.0069*Math.sin(2*L);
  const w = Math.acos((Math.sin(-0.833*RAD) - Math.sin(phi)*Math.sin(dec))/(Math.cos(phi)*Math.cos(dec)));
  const Jset = J2000 + (0.0009 + (w + lw)/(2*Math.PI) + n) + 0.0053*Math.sin(M) - 0.0069*Math.sin(2*L);
  return {rise: fromJ(Jnoon - (Jset - Jnoon)), set: fromJ(Jset), noon: fromJ(Jnoon)};
}
function legalWindow(date, rule){
  const st = sunTimes(date, S.lat, S.lon), h = HOURS[rule];
  return {rise: st.rise, set: st.set, start: new Date(st.rise - (h.before||0)*60000), end: new Date(+st.set + (h.after||0)*60000)};
}
function moon(date){
  const jd = date.valueOf()/DAYMS + 2440587.5;
  const p = (((jd - 2451550.26)/29.530588853) % 1 + 1) % 1;
  const illum = Math.round((1 - Math.cos(2*Math.PI*p))/2*100);
  const names = ["New moon","Waxing crescent","First quarter","Waxing gibbous","Full moon","Waning gibbous","Last quarter","Waning crescent"];
  const glyph = ["🌑","🌒","🌓","🌔","🌕","🌖","🌗","🌘"];
  const i = Math.round(p*8) % 8;
  return {name: names[i], glyph: glyph[i], illum};
}

/* ---------- seasons ---------- */
function seasonsFor(sp, county){ return sp.seasons(county) || []; }
function openSeason(sp, county, day){ return seasonsFor(sp, county).find(s => day >= s.start && day <= s.end) || null; }
function nextSeason(sp, county, day){ return seasonsFor(sp, county).filter(s => s.start > day).sort((a, b) => a.start < b.start ? -1 : 1)[0] || null; }
const isSunday = d => d.getDay() === 0;
function closedToday(sp, d){ return sp.migratory && isSunday(d); }

/* ---------- tabs & sheet ---------- */
let current = "today";
function show(v){
  current = v;
  document.querySelectorAll(".tab").forEach(t => t.setAttribute("aria-selected", String(t.dataset.v === v)));
  for(const id of ["today","species","log","sos"]) $("v-"+id).hidden = id !== v;
  ({today:renderToday, species:renderSpecies, log:renderLog, sos:renderSOS})[v]();
  renderInstall();
  window.scrollTo({top:0});
  if(v !== "sos") stopGeoWatch();
}
document.querySelectorAll(".tab").forEach(t => t.onclick = () => show(t.dataset.v));
function openSheet(title){ $("sheetTitle").textContent = title; const b = $("sheetBody"); b.textContent = ""; $("sheet").hidden = false; $("sheet").scrollTop = 0; document.body.style.overflow = "hidden"; return b; }
function closeSheet(){ $("sheet").hidden = true; document.body.style.overflow = ""; }
$("sheetClose").onclick = closeSheet;
document.addEventListener("keydown", e => { if(e.key === "Escape" && !$("sheet").hidden) closeSheet(); });

/* ---------- location ---------- */
$("btnWhere").onclick = openWhere;
function openWhere(){
  const b = openSheet("Your hunting spot");
  const c = el("div","card");
  c.append(el("div","sub","Your county sets the season dates and zones. Your GPS position sets sunrise, legal light and wind."));
  const f = el("div","fld"); const lab = el("label",null,"County"); lab.htmlFor = "selCounty";
  const sel = el("select"); sel.id = "selCounty";
  for(const n of COUNTIES){ const o = el("option",null,n); o.value = n; if(n === S.county) o.selected = true; sel.append(o); }
  sel.onchange = () => { S.county = sel.value; saveSettings(); toast(S.county+" County saved"); };
  f.append(lab, sel); c.append(f);
  const g = el("button","btn primary block","📍 Use my GPS location");
  const msg = el("div","sub");
  g.onclick = () => locate(msg, sel);
  c.append(g, msg);
  if(S.gps) c.append(el("div","fine mono",`Saved spot: ${S.lat.toFixed(4)}, ${S.lon.toFixed(4)}`));
  const nm = el("div","fld"); const nl = el("label",null,"Your name for trophy cards (optional)"); nl.htmlFor = "inHunter";
  const ni = el("input"); ni.id = "inHunter"; ni.value = S.hunter || ""; ni.placeholder = "e.g. Martin L."; ni.maxLength = 40;
  ni.onchange = () => { S.hunter = ni.value.trim(); saveSettings(); };
  nm.append(nl, ni); c.append(nm);
  b.append(c);
  b.append(el("p","fine","Hunt Hero covers North Carolina seasons only. Your location never leaves this phone, except for weather lookups at the National Weather Service and a county lookup at the FCC."));
}
function locate(msg, sel){
  if(!navigator.geolocation){ msg.textContent = "This browser can't share location. Pick your county instead."; return; }
  msg.textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition(async p => {
    S.lat = p.coords.latitude; S.lon = p.coords.longitude; S.gps = true; pointsCache = null; saveSettings();
    msg.textContent = `Located (±${Math.round(p.coords.accuracy)} m). Looking up your county…`;
    try{
      const j = await getJSON(`https://geo.fcc.gov/api/census/area?lat=${S.lat}&lon=${S.lon}&censusYear=2020&format=json`);
      const r = j.results && j.results[0];
      if(r && r.state_code === "NC"){ const name = r.county_name.replace(/ County$/, ""); if(COUNTIES.includes(name)){ S.county = name; if(sel) sel.value = name; saveSettings(); } msg.textContent = `You're in ${S.county} County.`; }
      else if(r){ msg.textContent = `You're in ${r.county_name}, ${r.state_code}. Hunt Hero's seasons cover North Carolina only, so pick the NC county you hunt.`; }
      else msg.textContent = "Location saved. Pick your county above.";
    }catch(e){ msg.textContent = "Location saved. Couldn't look up the county, so pick it above."; }
    if(current === "today") renderToday();
  }, err => { msg.textContent = err.code === 1 ? "Location permission was denied. Pick your county above; times will use the default spot." : "Couldn't get a GPS fix. Try again outside, or pick your county."; }, {enableHighAccuracy:true, timeout:20000, maximumAge:60000});
}

/* ---------- weather (NWS) ---------- */
let pointsCache = null;
const DIRS = {N:0,NNE:22.5,NE:45,ENE:67.5,E:90,ESE:112.5,SE:135,SSE:157.5,S:180,SSW:202.5,SW:225,WSW:247.5,W:270,WNW:292.5,NW:315,NNW:337.5};
const COMPASS = Object.keys(DIRS);
const dirName = d => COMPASS[Math.round(((d%360)+360)%360/22.5) % 16];
let wxCache = null;
async function weather(){
  const key = S.lat.toFixed(3)+","+S.lon.toFixed(3);
  if(wxCache && wxCache.key === key && Date.now() - wxCache.t < 10*60000) return wxCache.data;
  if(!pointsCache){
    const p = await getJSON(`https://api.weather.gov/points/${S.lat.toFixed(4)},${S.lon.toFixed(4)}`);
    pointsCache = {hourly: p.properties.forecastHourly, daily: p.properties.forecast, stations: p.properties.observationStations};
  }
  const [hr, daily] = await Promise.all([getJSON(pointsCache.hourly), getJSON(pointsCache.daily).catch(() => null)]);
  let obs = null;
  try{
    const st = await getJSON(pointsCache.stations);
    const id = st.features && st.features[0] && st.features[0].properties.stationIdentifier;
    if(id){ const o = await getJSON(`https://api.weather.gov/stations/${id}/observations?limit=12`); obs = o.features || []; }
  }catch(e){}
  const data = {periods: hr.properties.periods, obs, daily: daily ? daily.properties.periods : []};
  wxCache = {key, t: Date.now(), data};
  return data;
}
function pressureTrend(obs){
  if(!obs || !obs.length) return null;
  const pts = obs.map(f => ({t: new Date(f.properties.timestamp), p: f.properties.barometricPressure && f.properties.barometricPressure.value}))
    .filter(x => x.p != null).sort((a, b) => b.t - a.t);
  if(!pts.length) return null;
  const now = pts[0], old = pts.find(x => now.t - x.t >= 2.5*36e5) || pts[pts.length-1];
  const inHg = x => x.p*0.00029530;
  const diff = inHg(now) - inHg(old);
  return {now: inHg(now), trend: diff > 0.03 ? "Rising" : diff < -0.03 ? "Falling" : "Steady", diff};
}
function compassSVG(fromDeg, mph){
  const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg");
  s.setAttribute("viewBox","0 0 150 150"); s.setAttribute("class","compass"); s.setAttribute("role","img");
  s.setAttribute("aria-label", `Wind from the ${dirName(fromDeg)}, scent drifting ${dirName(fromDeg+180)}`);
  const to = fromDeg + 180;
  // scent cone toward downwind side
  const cone = (a, r) => [75 + Math.sin(RAD*a)*r, 75 - Math.cos(RAD*a)*r];
  const [x1, y1] = cone(to - 28, 66), [x2, y2] = cone(to + 28, 66);
  s.innerHTML = `
    <circle cx="75" cy="75" r="70" fill="#0c0a07" stroke="#3d3629" stroke-width="2"/>
    <path d="M75 75 L${x1.toFixed(1)} ${y1.toFixed(1)} A66 66 0 0 1 ${x2.toFixed(1)} ${y2.toFixed(1)} Z" fill="#ff6b1a" fill-opacity=".32"/>
    ${["N","E","S","W"].map((t, i) => { const [x, y] = cone(i*90, 57); return `<text x="${x}" y="${y+5}" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="14" font-weight="600" fill="${t==="N"?"#ff6b1a":"#b3a891"}">${t}</text>`; }).join("")}
    <g transform="rotate(${fromDeg} 75 75)">
      <line x1="75" y1="12" x2="75" y2="66" stroke="#7cc4ff" stroke-width="7" stroke-linecap="round"/>
      <path d="M75 78 L63 58 L87 58 Z" fill="#7cc4ff"/>
    </g>
    <circle cx="75" cy="75" r="9" fill="#f3ede1" stroke="#16130e" stroke-width="3"/>
    <text x="75" y="142" text-anchor="middle" font-family="IBM Plex Mono,monospace" font-size="12" fill="#b3a891">${mph} mph</text>`;
  return s;
}
const mphOf = s => { const m = String(s||"").match(/(\d+)(?:\s*to\s*(\d+))?/); return m ? (m[2] ? `${m[1]}–${m[2]}` : m[1]) : "–"; };

/* ---------- TODAY ---------- */
async function renderToday(){
  const v = $("v-today"); v.textContent = "";
  const now = new Date(), day = isoDay(now);
  if(day > SEASON_YEAR.end || day < SEASON_YEAR.start){
    const n = el("div","notice"); n.textContent = `Season data is for ${SEASON_YEAR.label}. Dates shown may be out of date; check ncwildlife.gov.`; v.append(n);
  }
  // legal light
  const w = legalWindow(now, "standard"), mig = legalWindow(now, "migratory");
  let state, head, sub, cls;
  if(now < w.start){ cls = "off"; state = "Not yet legal"; head = `Legal at ${fmtT(w.start)}`; sub = `in ${dur(w.start - now)}`; }
  else if(now <= w.end){ cls = "on"; state = "Legal shooting light"; head = `Until ${fmtT(w.end)}`; sub = `${dur(w.end - now)} left`; }
  else { const t = legalWindow(new Date(now.getTime()+DAYMS), "standard"); cls = "off"; state = "Closed for today"; head = `Legal at ${fmtT(t.start)}`; sub = "tomorrow"; }
  const L = el("div","card light "+cls);
  L.append(el("div","state",state), el("div","big",head), el("div","mid",sub));
  // day line
  const t0 = +w.start - 90*60000, t1 = +w.end + 90*60000, pct = t => Math.max(0, Math.min(100, (t - t0)/(t1 - t0)*100));
  const line = el("div","dayline");
  const seg = (a, b, col) => { const s = el("div","seg"); s.style.left = pct(a)+"%"; s.style.width = (pct(b)-pct(a))+"%"; s.style.background = col; line.append(s); };
  seg(+w.start, +w.rise, "#7a3a12"); seg(+w.rise, +w.set, "#ff6b1a"); seg(+w.set, +w.end, "#7a3a12");
  if(now >= t0 && now <= t1){ const n = el("div","now"); n.style.left = `calc(${pct(+now)}% - 2px)`; line.append(n); }
  const lab = el("div","daylabels"); lab.append(el("span",null,fmtT(w.start)), el("span",null,"sunrise "+fmtT(w.rise)), el("span",null,"sunset "+fmtT(w.set)), el("span",null,fmtT(w.end)));
  L.append(line, lab);
  const times = el("div","times");
  const tb = (k, val) => { const d = el("div"); d.append(el("small",null,k), el("b",null,val)); return d; };
  times.append(tb("Most game", `${fmtT(w.start)}–${fmtT(w.end)}`), tb("Dove & waterfowl", `${fmtT(mig.start)}–${fmtT(mig.end)}`));
  L.append(times);
  L.append(el("div","fine", (S.gps ? "Calculated for your GPS spot. " : "Calculated for the default spot (Asheville). Tap 📍 to use your GPS. ") + "Coyotes, feral swine, raccoons and opossums may also be hunted at night on private land."));
  v.append(L);

  if(isSunday(now)){
    const n = el("div","notice");
    n.textContent = "Sunday rules: no firearms hunting 9:30 AM – 12:30 PM (except on licensed preserves), none within 500 yards of a place of worship, and no migratory bird hunting at all. Archery is unrestricted.";
    v.append(n);
  }

  // open today
  v.append(Object.assign(el("h2","sec"), {innerHTML: `Open today <span>${S.county} Co.</span>`}));
  const ol = el("div","openlist");
  const open = [], soon = [];
  for(const sp of SPECIES){
    const o = openSeason(sp, S.county, day);
    if(o && !closedToday(sp, now)) open.push({sp, o});
    else { const n = nextSeason(sp, S.county, day); if(n && daysBetween(day, n.start) <= 45) soon.push({sp, n}); }
  }
  for(const {sp, o} of open){
    const b = el("button","open"); b.append(el("span","dot"));
    const t = el("div"); t.append(el("div","nm",sp.short), el("div","sn",o.name)); b.append(t);
    const left = daysBetween(day, o.end);
    b.append(el("div","r", o.end >= "2027-06-30" ? "year-round" : left === 0 ? "last day" : `through ${fmtD(o.end)}`));
    b.onclick = () => openSpecies(sp); ol.append(b);
  }
  if(!open.length) ol.append(el("div","empty","Nothing is open in your county today."));
  v.append(ol);
  if(soon.length){
    v.append(el("h2","sec","Opening soon"));
    const sl = el("div","openlist");
    for(const {sp, n} of soon.sort((a, b) => a.n.start < b.n.start ? -1 : 1)){
      const b = el("button","open"); const d = el("span","dot soon"); b.append(d);
      const t = el("div"); t.append(el("div","nm",sp.short), el("div","sn",n.name)); b.append(t);
      b.append(el("div","r", `${fmtD(n.start)} · ${daysBetween(day, n.start)} d`));
      b.onclick = () => openSpecies(sp); sl.append(b);
    }
    v.append(sl);
  }

  // wind & conditions
  v.append(el("h2","sec","Wind & scent"));
  const W = el("div","card"); W.append(el("div","empty","Loading the National Weather Service forecast…")); v.append(W);
  const C = el("div","stats"); v.append(C);
  try{
    const {periods, obs, daily} = await weather();
    if(current !== "today") return;
    const p0 = periods[0], from = DIRS[p0.windDirection] ?? 0, mph = mphOf(p0.windSpeed);
    W.textContent = "";
    const g = el("div","windgrid"); g.append(compassSVG(from, mph));
    const txt = el("div");
    txt.append(el("div","mid",`Wind from the ${p0.windDirection || "–"}`));
    const down = dirName(from + 180);
    txt.append(el("p",null,`Your scent drifts ${down}. Game ${down} of you will smell you; game ${p0.windDirection} of you won't. Set up ${down} of where you expect animals, and walk in from the ${down} side.`));
    g.append(txt); W.append(g);
    const hs = el("div","hours");
    for(const p of periods.slice(0, 12)){
      const d = DIRS[p.windDirection] ?? 0, c = el("div","hr");
      c.append(el("div","t",new Date(p.startTime).toLocaleTimeString([], {hour:"numeric"})));
      const a = el("div","a","↑"); a.style.transform = `rotate(${d+180}deg)`; a.title = `from ${p.windDirection}`;
      c.append(a, el("div","s",(p.windDirection||"")+" "+mphOf(p.windSpeed)));
      hs.append(c);
    }
    W.append(el("div","sub","Next 12 hours (arrows point where the wind, and your scent, is going):"), hs);
    if(new Set(periods.slice(0, 6).map(p => p.windDirection)).size > 2) W.append(el("div","warnbox","Wind is shifting over the next few hours. Plan an exit route that keeps your scent off the trail."));
    const pt = pressureTrend(obs), m = moon(now);
    const stat = (k, b, s) => { const d = el("div","stat"); d.append(el("small",null,k), el("b",null,b), el("span",null,s)); return d; };
    const pop = p0.probabilityOfPrecipitation && p0.probabilityOfPrecipitation.value;
    C.append(stat("Temp", `${p0.temperature}°`, p0.shortForecast));
    C.append(stat("Pressure", pt ? pt.now.toFixed(2) : "–", pt ? `${pt.trend} (3 h)` : "no station data"));
    C.append(stat("Moon", `${m.glyph} ${m.illum}%`, m.name));
    if(daily && daily.length) v.append(forecastCard(daily));
  }catch(e){
    W.textContent = ""; W.append(el("div","empty","Couldn't reach the National Weather Service. Check your signal, then reopen this tab."));
    const m = moon(now); const d = el("div","stat"); d.append(el("small",null,"Moon"), el("b",null,`${m.glyph} ${m.illum}%`), el("span",null,m.name)); C.append(d);
  }
  v.append(reportCard());
  v.append(sourcesNote());
}
function wxIcon(p){
  const f = (p.shortForecast || "").toLowerCase();
  if(/thunder/.test(f)) return "⛈"; if(/snow|flurr/.test(f)) return "❄"; if(/sleet|freezing|ice/.test(f)) return "🧊";
  if(/rain|shower|drizzle/.test(f)) return "🌧"; if(/fog|haze|mist/.test(f)) return "🌫";
  if(/partly|mostly sunny|mostly clear/.test(f)) return p.isDaytime ? "⛅" : "☁";
  if(/cloud|overcast/.test(f)) return "☁"; return p.isDaytime ? "☀" : "🌙";
}
function forecastCard(daily){
  const frag = document.createDocumentFragment();
  frag.append(el("h2","sec","Forecast"));
  const c = el("div","card fc");
  for(const p of daily.slice(0, 8)){
    const d = document.createElement("details"); d.className = "fcrow";
    const s = document.createElement("summary");
    const pop = p.probabilityOfPrecipitation && p.probabilityOfPrecipitation.value;
    s.append(el("span","fcname",p.name), el("span","fcico",wxIcon(p)), el("span","fctemp mono",`${p.temperature}°`),
      el("span","fcdesc",p.shortForecast), el("span","fcmeta mono",[pop ? `💧${pop}%` : "", `${p.windDirection || ""} ${mphOf(p.windSpeed)}`].filter(Boolean).join("  ")));
    d.append(s, el("p","fcdetail",p.detailedForecast));
    c.append(d);
  }
  c.append(el("div","fine","Tap a period for the full NWS forecast."));
  frag.append(c);
  return frag;
}
function reportCard(){
  const c = el("div","card");
  c.append(el("div","mid","Got one? Report it"));
  c.append(el("div","sub","Deer, bear and turkey must be reported before you skin, quarter, leave or hand off the animal, and no later than noon the next day."));
  const r = el("div","row");
  const a = el("a","btn primary","Report online"); a.href = SOURCES.report; a.target = "_blank"; a.rel = "noopener";
  const p = el("a","btn",`📞 ${SOURCES.reportPhoneWords}`); p.href = "tel:"+SOURCES.reportPhone.replace(/-/g,"");
  r.append(a, p); c.append(r);
  c.append(el("div","fine mono",`Phone: ${SOURCES.reportPhone} (touch-tone) · or use the Go Outdoors NC app, which works without signal.`));
  return c;
}
function sourcesNote(){
  const p = el("p","fine");
  p.append(`Season data: NC Wildlife Resources Commission, ${SEASON_YEAR.label}. Weather: National Weather Service. Hunt Hero is a free helper, not the law; always confirm in the official `);
  const a = el("a",null,"regulations digest"); a.href = SOURCES.digest; a.target = "_blank"; a.rel = "noopener"; p.append(a, ".");
  return p;
}

/* ---------- species media (Wikipedia / Wikimedia Commons / Wikidata) ---------- */
const MEDIA = load("hh_media_v2", {});
const stripTags = s => { const d = document.createElement("div"); d.innerHTML = s || ""; return (d.textContent || "").trim(); };
const creditOf = m => [stripTags(m.Artist && m.Artist.value), m.LicenseShortName && m.LicenseShortName.value].filter(Boolean).join(" · ");
const cleanTitle = t => t.replace(/^File:/, "").replace(/\.[a-z0-9]+$/i, "").replace(/[_]+/g, " ");
function commonsAudio(page){
  const vi = page.videoinfo && page.videoinfo[0]; if(!vi) return null;
  const ders = vi.derivatives || [], mp3 = ders.find(d => /mp3|mpeg/.test((d.type || "") + (d.transcodekey || "")));
  return {url: (mp3 && mp3.src) || vi.url, type: mp3 ? "audio/mpeg" : "", title: cleanTitle(page.title), credit: creditOf(vi.extmetadata || {}) || "Wikimedia Commons", page: vi.descriptionurl};
}
function commonsVideo(page){
  const vi = page.videoinfo && page.videoinfo[0]; if(!vi) return null;
  const ders = (vi.derivatives || []).filter(d => /video/.test(d.type || ""));
  const pick = k => ders.find(d => (d.transcodekey || "").startsWith(k));
  const srcs = [pick("480p"), pick("360p"), pick("720p")].filter(Boolean).map(d => ({src: d.src, type: (d.type || "").split(";")[0]}));
  if(!srcs.length) srcs.push({src: vi.url, type: ""});
  return {sources: srcs, poster: vi.thumburl, title: cleanTitle(page.title), credit: creditOf(vi.extmetadata || {}) || "Wikimedia Commons", page: vi.descriptionurl};
}
async function commonsSearch(term, kind, limit){
  const q = `"${term}" filetype:${kind}`;
  const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=${limit}&gsrsearch=${encodeURIComponent(q)}&prop=videoinfo&viprop=url|derivatives|extmetadata&viurlwidth=640&format=json&origin=*`);
  const pages = j.query ? Object.values(j.query.pages).sort((a, b) => (a.index || 0) - (b.index || 0)) : [];
  return pages.map(kind === "audio" ? commonsAudio : commonsVideo).filter(Boolean);
}
async function media(sp){
  const c = MEDIA[sp.id];
  if(c && Date.now() - c.t < 7*DAYMS) return c;
  const out = {t: Date.now(), sounds: [], videos: []};
  const seen = new Set(), addSound = x => { if(x && x.url && !seen.has(x.url) && out.sounds.length < 4){ seen.add(x.url); out.sounds.push(x); } };
  // photo
  try{
    const sum = await getJSON(`https://en.wikipedia.org/api/rest_v1/page/summary/${sp.wiki}`);
    out.thumb = sum.thumbnail && sum.thumbnail.source;
    const orig = sum.originalimage && sum.originalimage.source;
    if(orig){
      try{
        const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&titles=File:${encodeURIComponent(decodeURIComponent(orig.split("/").pop()))}&prop=imageinfo&iiprop=extmetadata|url&iiurlwidth=1100&format=json&origin=*`);
        const pg = Object.values(j.query.pages)[0], ii = pg.imageinfo && pg.imageinfo[0];
        if(ii){ out.img = ii.thumburl || ii.url; out.imgPage = ii.descriptionurl; out.credit = creditOf(ii.extmetadata || {}); }
      }catch(e){}
    }
  }catch(e){}
  // hand-picked public-domain recordings first
  for(const x of (sp.media && sp.media.sounds) || []) addSound(Object.assign({type: "audio/mpeg"}, x));
  // Wikidata's featured recording for the species
  try{
    const wd = await getJSON(`https://www.wikidata.org/w/api.php?action=wbgetentities&sites=enwiki&titles=${sp.wiki}&props=claims&format=json&origin=*`);
    const ent = Object.values(wd.entities)[0], cl = (ent && ent.claims && ent.claims.P51) || [];
    for(const c of cl.slice(0, 2)){
      const fn = c.mainsnak.datavalue && c.mainsnak.datavalue.value; if(!fn) continue;
      const j = await getJSON(`https://commons.wikimedia.org/w/api.php?action=query&titles=File:${encodeURIComponent(fn)}&prop=videoinfo&viprop=url|derivatives|extmetadata&format=json&origin=*`);
      addSound(commonsAudio(Object.values(j.query.pages)[0]));
    }
  }catch(e){}
  // Commons search by scientific and common names
  const terms = (sp.media && sp.media.terms) || [sp.name];
  for(const t of terms){ if(out.sounds.length >= 4) break; try{ (await commonsSearch(t, "audio", 6)).forEach(addSound); }catch(e){} }
  const vseen = new Set();
  for(const t of terms){ if(out.videos.length >= 3) break; try{ for(const v of await commonsSearch(t, "video", 5)){ if(!vseen.has(v.page) && out.videos.length < 3){ vseen.add(v.page); out.videos.push(v); } } }catch(e){} }
  if(out.img || out.thumb || out.sounds.length){ MEDIA[sp.id] = out; save("hh_media_v2", MEDIA); }
  return out;
}

/* ---------- SPECIES ---------- */
function renderSpecies(){
  const v = $("v-species"); v.textContent = "";
  const day = isoDay(new Date());
  v.append(Object.assign(el("h2","sec"), {innerHTML: `Species <span>${S.county} Co.</span>`}));
  const g = el("div","sgrid");
  for(const sp of SPECIES){
    const b = el("button","sp"); b.setAttribute("aria-label", sp.name);
    const im = el("div","img"); b.append(im);
    const m = el("div","meta"); m.append(el("div","nm",sp.short));
    const o = openSeason(sp, S.county, day), r = el("div","row");
    r.append(el("span","pill "+(o && !closedToday(sp, new Date()) ? "ok" : ""), o ? (closedToday(sp, new Date()) ? "Closed Sundays" : "Open") : "Closed"));
    r.append(el("span","pill "+(sp.ecall ? "ok" : "bad"), sp.ecall ? "E-calls OK" : "No e-calls"));
    m.append(r); b.append(m);
    b.onclick = () => openSpecies(sp);
    g.append(b);
    media(sp).then(md => { const u = md.thumb || md.img; if(u) im.style.backgroundImage = `url("${u}")`; });
  }
  v.append(g);
  v.append(el("p","fine","Photos and sounds: Wikipedia and Wikimedia Commons contributors, credited on each species page."));
}
function openSpecies(sp){
  const b = openSheet(sp.name);
  const day = isoDay(new Date()), now = new Date();
  const hero = el("div","hero"); b.append(hero);
  const credit = el("div","credit"); b.append(credit);
  // status
  const o = openSeason(sp, S.county, day), n = nextSeason(sp, S.county, day);
  const st = el("div","card");
  const sunday = closedToday(sp, now);
  st.append(el("div","state", o && !sunday ? "Open now" : "Closed"));
  st.append(el("div","big", o ? (sunday ? "No hunting Sundays" : (o.end >= "2027-06-30" ? "Year-round" : `Through ${fmtD(o.end)}`)) : n ? `Opens ${fmtD(n.start)}` : "No more dates this season"));
  st.append(el("div","sub",`${S.county} County · ${sp.zone(S.county)}`));
  b.append(st);
  // sound + e-call legality
  const snd = el("div","card");
  snd.append(el("div","row"), el("div"));
  const pill = el("span","pill "+(sp.ecall ? "ok" : "bad"), sp.ecall ? "Electronic calls: LEGAL" : "Electronic calls: ILLEGAL");
  snd.firstChild.append(el("div","mid","Sound"), pill);
  snd.append(el("div","sub",sp.ecallNote));
  const sndBody = el("div","empty","Looking for recordings…"); snd.append(sndBody);
  b.append(snd);
  const vid = el("div","card"); vid.append(el("div","mid","Video"));
  const vidBody = el("div","empty","Looking for videos…"); vid.append(vidBody);
  const yt = el("div","row");
  const ytl = (label, q) => { const a = el("a","btn",label); a.href = "https://www.youtube.com/results?search_query=" + encodeURIComponent(q); a.target = "_blank"; a.rel = "noopener"; return a; };
  yt.append(ytl("▶ " + sp.short + " in the wild", sp.name + " in the wild"), ytl("▶ How to hunt " + sp.short.toLowerCase(), "how to hunt " + sp.name.toLowerCase()));
  vid.append(yt);
  b.append(vid);
  // seasons
  const sc = el("div","card"); sc.append(el("div","mid","Seasons " + SEASON_YEAR.label));
  const sl = el("div","seasons");
  for(const s of seasonsFor(sp, S.county)){
    const r = el("div","season"); const on = day >= s.start && day <= s.end;
    const nm = el("span",null,s.name); if(on) nm.append(" ", el("span","pill ok","open"));
    r.append(nm, el("span","d", s.start === s.end ? fmtDY(s.start) : `${fmtD(s.start)} – ${fmtDY(s.end)}`));
    sl.append(r);
  }
  if(!seasonsFor(sp, S.county).length) sl.append(el("div","empty","No season for this species in your county."));
  sc.append(sl);
  const zn = sp.zoneNote && sp.zoneNote(S.county); if(zn) sc.append(el("div","warnbox",zn));
  if(sp.extraNote) sc.append(el("div","sub",sp.extraNote));
  b.append(sc);
  // limits & hours
  const lc = el("div","card"); lc.append(el("div","mid","Limits & hours"));
  lc.append(el("p",null,sp.limits));
  const hr = HOURS[sp.hours];
  if(hr.night) lc.append(el("p",null,`Legal hours: ${hr.label}.`));
  else { const w = legalWindow(now, sp.hours); lc.append(el("p",null,`Legal hours: ${hr.label}. Today: ${fmtT(w.start)} – ${fmtT(w.end)}.`)); }
  if(sp.orange) lc.append(Object.assign(el("div","warnbox"), {textContent: "🟧 " + sp.orange}));
  b.append(lc);
  // tips
  b.append(el("h2","sec","Tips & tactics"));
  const tl = el("div","tips");
  for(const [h, p] of sp.tips){ const t = el("div","tip"); t.append(el("b",null,h), el("p",null,p)); tl.append(t); }
  b.append(tl);
  if(sp.big) b.append(reportCard());
  const lg = el("button","btn primary block","＋ Log a " + sp.short.toLowerCase() + " harvest");
  lg.onclick = () => { closeSheet(); show("log"); openHarvestForm(null, sp.id); };
  b.append(lg);
  b.append(sourcesNote());
  media(sp).then(md => {
    const u = md.img || md.thumb;
    if(u) hero.style.backgroundImage = `url("${u}")`; else hero.hidden = true;
    credit.textContent = "";
    if(md.credit || md.imgPage){ credit.append("Photo: " + (md.credit || "Wikimedia Commons") + " "); if(md.imgPage){ const a = el("a",null,"(source)"); a.href = md.imgPage; a.target = "_blank"; a.rel = "noopener"; credit.append(a); } }
    sndBody.textContent = "";
    if(md.sounds && md.sounds.length){
      for(const x of md.sounds){
        const w = el("div","clip"); w.append(el("div","cliptitle",x.title));
        const au = document.createElement("audio"); au.controls = true; au.preload = "none";
        const src = document.createElement("source"); src.src = x.url; if(x.type) src.type = x.type; au.append(src);
        const cr = el("div","credit",(x.credit || "Wikimedia Commons") + " ");
        if(x.page){ const a = el("a",null,"(source)"); a.href = x.page; a.target = "_blank"; a.rel = "noopener"; cr.append(a); }
        w.append(au, cr); sndBody.append(w);
      }
      sndBody.append(el("div","fine", sp.ecall ? "These are field recordings for learning. For calling, an electronic caller or a Bluetooth speaker carries far better than a phone speaker." : "For learning and identification only. Playing recordings to attract this species is illegal in NC."));
    } else sndBody.append(el("div","empty","No openly licensed recording found for this species yet."));
    vidBody.textContent = "";
    if(md.videos && md.videos.length){
      for(const x of md.videos){
        const w = el("div","clip"); w.append(el("div","cliptitle",x.title));
        const v = document.createElement("video"); v.controls = true; v.preload = "none"; v.playsInline = true; if(x.poster) v.poster = x.poster;
        for(const s2 of x.sources){ const so = document.createElement("source"); so.src = s2.src; if(s2.type) so.type = s2.type; v.append(so); }
        const cr = el("div","credit",(x.credit || "Wikimedia Commons") + " ");
        if(x.page){ const a = el("a",null,"(source)"); a.href = x.page; a.target = "_blank"; a.rel = "noopener"; cr.append(a); }
        w.append(v, cr); vidBody.append(w);
      }
    } else vidBody.textContent = "No openly licensed video found here yet. Try the YouTube links below.";
  });
}

/* ---------- harvest storage (IndexedDB) ---------- */
let dbp = null;
function db(){
  if(dbp) return dbp;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open("hunthero", 1);
    r.onupgradeneeded = () => r.result.createObjectStore("harvests", {keyPath: "id"});
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
  return dbp;
}
async function tx(mode, fn){ const d = await db(); return new Promise((res, rej) => { const t = d.transaction("harvests", mode); const st = t.objectStore("harvests"); const out = fn(st); t.oncomplete = () => res(out && out.result !== undefined ? out.result : out); t.onerror = () => rej(t.error); }); }
const allHarvests = async () => { const d = await db(); return new Promise((res, rej) => { const r = d.transaction("harvests").objectStore("harvests").getAll(); r.onsuccess = () => res(r.result || []); r.onerror = () => rej(r.error); }); };
const putHarvest = h => tx("readwrite", st => st.put(h));
const delHarvest = id => tx("readwrite", st => st.delete(id));
const inSeasonYear = h => h.date >= SEASON_YEAR.start && h.date <= SEASON_YEAR.end;

/* ---------- LOG ---------- */
const photoURLs = new Map();
function photoURL(h){ if(!h.photo) return null; if(!photoURLs.has(h.id)) photoURLs.set(h.id, URL.createObjectURL(h.photo)); return photoURLs.get(h.id); }
async function renderLog(){
  const v = $("v-log"); v.textContent = "";
  let list = [];
  try{ list = await allHarvests(); }catch(e){ v.append(el("div","badbox","This browser blocked on-phone storage (private mode?). The log can't save here.")); return; }
  list.sort((a, b) => (b.date + b.time) < (a.date + a.time) ? -1 : 1);
  const add = el("button","btn primary block","＋ Log a harvest"); add.onclick = () => openHarvestForm(); v.append(add);
  const yr = list.filter(inSeasonYear);
  // tally
  v.append(Object.assign(el("h2","sec"), {innerHTML: `Season limits <span>${SEASON_YEAR.label}</span>`}));
  const T = el("div","card tally"), today = isoDay(new Date());
  let any = false;
  for(const sp of SPECIES){
    if(!sp.limit) continue;
    const mine = yr.filter(h => h.species === sp.id);
    if(!mine.length && !sp.big) continue;
    any = true;
    const r = el("div","trow"), top = el("div","spread");
    if(sp.limit.season){
      const n = mine.length; top.append(el("b",null,sp.short), el("span","mono",`${n} of ${sp.limit.season}`));
      const bar = el("div","bar"), i = el("i"); i.style.width = Math.min(100, n/sp.limit.season*100)+"%"; if(n >= sp.limit.season) i.style.background = "var(--bad)"; bar.append(i);
      r.append(top, bar);
      if(sp.limit.sub){ const k = mine.filter(h => h[sp.limit.sub.field] === sp.limit.sub.value).length; r.append(el("div","sub",`${sp.limit.sub.label}: ${k} of ${sp.limit.sub.max}`)); }
    } else {
      const n = mine.filter(h => h.date === today).length;
      top.append(el("b",null,sp.short), el("span","mono",`today ${n} of ${sp.limit.daily} · season ${mine.length}`)); r.append(top);
    }
    T.append(r);
  }
  if(!any) T.append(el("div","empty","Your deer, bear and turkey tallies show here, counting against the season limits."));
  v.append(T);
  // badges
  v.append(el("h2","sec","Season goals"));
  const B = el("div","badges"), got = new Set(yr.map(h => h.species));
  for(const s of SLAMS){
    const done = s.need.every(id => got.has(id)), c = el("div","badge"+(done ? " got" : ""));
    c.append(el("b",null,(done ? "★ " : "") + s.name), el("small",null,s.desc));
    const ch = el("div","checks"); for(const id of s.need) ch.append(el("span","pill "+(got.has(id) ? "orange" : ""), SP[id].short)); c.append(ch);
    B.append(c);
  }
  v.append(B);
  // bests
  const best = (id, f) => list.filter(h => h.species === id && +h[f] > 0).sort((a, b) => +b[f] - +a[f])[0];
  const bests = [["deer","points","pts","Most antler points"],["deer","spread","″ spread","Widest spread"],["deer","weight","lb","Heaviest deer"],["bear","weight","lb","Heaviest bear"],["turkey","beard","″ beard","Longest beard"],["hog","weight","lb","Biggest hog"]]
    .map(([id, f, u, label]) => { const h = best(id, f); return h ? {label, val: `${h[f]} ${u}`, h} : null; }).filter(Boolean);
  if(bests.length){
    v.append(el("h2","sec","Personal records"));
    const P = el("div","card");
    for(const b of bests){ const r = el("div","spread"); r.append(el("span",null,b.label), el("b","mono",`${b.val} · ${fmtD(b.h.date)}`)); P.append(r); }
    v.append(P);
  }
  // entries
  v.append(Object.assign(el("h2","sec"), {innerHTML: `Harvests <span>${list.length}</span>`}));
  const E = el("div","entries");
  if(!list.length) E.append(el("div","empty","Nothing logged yet. Tap \"Log a harvest\" after your next success, and snap a photo for a trophy card."));
  for(const h of list){
    const sp = SP[h.species], b = el("button","entry"), ph = el("div","ph");
    const u = photoURL(h); if(u) ph.style.backgroundImage = `url("${u}")`; else ph.textContent = "📷";
    const t = el("div"); t.append(el("div","nm",sp ? sp.short : h.species), el("div","sub",`${fmtDY(h.date)} · ${h.county} Co.`), el("div","sub mono",statLine(h) || "—"));
    if(sp && sp.big && !h.reported) t.append(el("span","pill warn","Not marked reported"));
    b.append(ph, t); b.onclick = () => openHarvest(h); E.append(b);
  }
  v.append(E);
  // backup
  v.append(el("h2","sec","Backup"));
  const K = el("div","card");
  K.append(el("div","sub","Your log lives only on this phone. Clearing browser data erases it. Back it up after each hunt."));
  const r = el("div","row");
  const ex = el("button","btn","⬇ Back up to file"); ex.onclick = exportLog;
  const im = el("button","btn","⬆ Restore from file"); im.onclick = () => $("importInput").click();
  r.append(ex, im); K.append(r); v.append(K);
}
function statLine(h){
  const p = [];
  if(h.sex) p.push(h.sex);
  if(h.points) p.push(`${h.points} pts`);
  if(h.spread) p.push(`${h.spread}″ spread`);
  if(h.beard) p.push(`${h.beard}″ beard`);
  if(h.spurs) p.push(`${h.spurs}″ spurs`);
  if(h.weight) p.push(`${h.weight} lb`);
  if(h.species2) p.push(h.species2);
  return p.join(" · ");
}

/* harvest form */
const WEAPONS = ["Rifle","Shotgun","Muzzleloader","Bow","Crossbow","Handgun","Other"];
const FIELD_DEF = {
  sex: sp => ({label: sp.id === "deer" ? "Antlered or antlerless" : "Sex", type: "select", options: sp.id === "deer" ? ["Antlered","Antlerless"] : ["Male","Female"]}),
  points: () => ({label: "Antler points", type: "number", step: 1}),
  spread: () => ({label: "Inside spread (in)", type: "number", step: 0.25}),
  weight: () => ({label: "Weight (lb)", type: "number", step: 0.5}),
  beard: () => ({label: "Beard length (in)", type: "number", step: 0.25}),
  spurs: () => ({label: "Spur length (in)", type: "number", step: 0.125}),
  species2: () => ({label: "Duck species", type: "text"}),
  weapon: () => ({label: "Weapon", type: "select", options: WEAPONS}),
};
let pendingPhoto = null;
function openHarvestForm(existing, presetSpecies){
  const h = existing ? Object.assign({}, existing) : {id: "h"+Date.now().toString(36)+Math.random().toString(36).slice(2,6), species: presetSpecies || "deer", date: isoDay(new Date()), time: `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`, county: S.county};
  pendingPhoto = existing ? existing.photo || null : null;
  const b = openSheet(existing ? "Edit harvest" : "Log a harvest");
  const f = el("form","f"); f.noValidate = true; b.append(f);
  const fld = (label, input, id) => { const d = el("div","fld"); const l = el("label",null,label); l.htmlFor = id; input.id = id; d.append(l, input); return d; };
  // photo
  const ph = el("button","photo","📷 Tap to take or add a photo"); ph.type = "button";
  const setPh = blob => { if(blob){ ph.style.backgroundImage = `url("${URL.createObjectURL(blob)}")`; ph.textContent = ""; } };
  setPh(pendingPhoto);
  ph.onclick = () => $("photoInput").click();
  $("photoInput").onchange = async e => { const file = e.target.files && e.target.files[0]; e.target.value = ""; if(!file) return; try{ pendingPhoto = await shrinkPhoto(file); setPh(pendingPhoto); }catch(err){ toast("Couldn't read that photo"); } };
  f.append(ph);
  const sSel = el("select"); for(const sp of SPECIES){ const o = el("option",null,sp.short); o.value = sp.id; sSel.append(o); } sSel.value = h.species;
  f.append(fld("Species", sSel, "fSpecies"));
  const two = el("div","two");
  const dIn = el("input"); dIn.type = "date"; dIn.value = h.date; const tIn = el("input"); tIn.type = "time"; tIn.value = h.time || "";
  two.append(fld("Date", dIn, "fDate"), fld("Time", tIn, "fTime")); f.append(two);
  const cSel = el("select"); for(const n of COUNTIES){ const o = el("option",null,n); o.value = n; cSel.append(o); } cSel.value = h.county || S.county;
  f.append(fld("County", cSel, "fCounty"));
  const dyn = el("div","f"); f.append(dyn);
  const inputs = {};
  function buildFields(){
    dyn.textContent = ""; for(const k in inputs) delete inputs[k];
    const sp = SP[sSel.value], grid = el("div","two");
    for(const key of sp.fields){
      const def = FIELD_DEF[key](sp); let inp;
      if(def.type === "select"){ inp = el("select"); inp.append(el("option",null,"—")); inp.lastChild.value = ""; for(const o of def.options){ const op = el("option",null,o); op.value = o; inp.append(op); } }
      else { inp = el("input"); inp.type = def.type; if(def.step) inp.step = def.step; if(def.type === "number"){ inp.min = 0; inp.inputMode = "decimal"; } }
      if(h[key] != null) inp.value = h[key];
      inp.onchange = check; inputs[key] = inp;
      grid.append(fld(def.label, inp, "f_"+key));
    }
    dyn.append(grid);
    if(sp.big){
      const rep = el("div","card");
      rep.append(el("div","mid","Reported to NCWRC?"));
      const lab = el("label","row"); const cb = el("input"); cb.type = "checkbox"; cb.checked = !!h.reported; cb.style.width = "26px"; cb.style.height = "26px"; cb.id = "fReported";
      lab.append(cb, " Yes, I've reported this harvest"); inputs.reported = cb;
      const conf = el("input"); conf.value = h.confirmation || ""; conf.placeholder = "Authorization number (optional)";
      rep.append(lab, fld("Authorization number", conf, "fConf")); inputs.confirmation = conf;
      rep.append(reportCard().lastChild.previousSibling);
      dyn.append(rep);
    }
  }
  const notes = el("textarea"); notes.value = h.notes || ""; notes.placeholder = "Weather, wind, stand, the story…";
  const keepSpot = el("input"); keepSpot.type = "checkbox"; keepSpot.checked = !!h.spot; keepSpot.style.width = "26px"; keepSpot.style.height = "26px";
  const warn = el("div");
  const ok = el("label","row"); const okb = el("input"); okb.type = "checkbox"; okb.style.width = "26px"; okb.style.height = "26px"; ok.append(okb, " I've double-checked this is legal and within my limits"); ok.hidden = true;
  const spotRow = el("label","row"); spotRow.append(keepSpot, " Save my GPS spot with this entry (stays private on this phone)");
  const saveB = el("button","btn primary block", existing ? "Save changes" : "Save harvest"); saveB.type = "submit";
  sSel.onchange = () => { buildFields(); check(); };
  [dIn, cSel].forEach(i => i.onchange = check);
  buildFields();
  f.append(fld("Notes", notes, "fNotes"), spotRow, warn, ok, saveB);
  async function problems(){
    const sp = SP[sSel.value], out = [], date = dIn.value, list = (await allHarvests()).filter(x => x.id !== h.id);
    if(!date) return out;
    const sameYear = list.filter(x => x.species === sp.id && x.date >= SEASON_YEAR.start && x.date <= SEASON_YEAR.end && date >= SEASON_YEAR.start && date <= SEASON_YEAR.end);
    if(date >= SEASON_YEAR.start && date <= SEASON_YEAR.end){
      if(!openSeason(sp, cSel.value, date)) out.push(`There's no open ${sp.short.toLowerCase()} season in ${cSel.value} County on ${fmtDY(date)}.`);
      if(sp.migratory && parseDay(date).getDay() === 0) out.push("Migratory birds can't be hunted on Sundays.");
      if(sp.limit && sp.limit.season && sameYear.length + 1 > sp.limit.season) out.push(`This would be ${sp.short.toLowerCase()} #${sameYear.length + 1}; the season limit is ${sp.limit.season}.`);
      if(sp.limit && sp.limit.daily && list.filter(x => x.species === sp.id && x.date === date).length + 1 > sp.limit.daily) out.push(`That's over the daily limit of ${sp.limit.daily}.`);
      const sub = sp.limit && sp.limit.sub;
      if(sub && inputs[sub.field] && inputs[sub.field].value === sub.value && sameYear.filter(x => x[sub.field] === sub.value).length + 1 > sub.max) out.push(`That would exceed the limit of ${sub.max} ${sub.label} deer.`);
    }
    if(sp.id === "turkey" && inputs.weapon && /Rifle|Handgun/.test(inputs.weapon.value)) out.push("Rifles and handguns are illegal for turkey in NC.");
    return out;
  }
  async function check(){
    const p = await problems(); warn.textContent = "";
    if(p.length){ const box = el("div","badbox"); box.append(el("b",null,"Check this before saving:")); const ul = el("ul"); for(const x of p) ul.append(el("li",null,x)); box.append(ul); warn.append(box); ok.hidden = false; }
    else { ok.hidden = true; okb.checked = false; }
  }
  check();
  f.onsubmit = async e => {
    e.preventDefault();
    const p = await problems();
    if(p.length && !okb.checked){ await check(); toast("Review the warning first"); warn.scrollIntoView({behavior:"smooth", block:"center"}); return; }
    const sp = SP[sSel.value];
    const rec = {id: h.id, species: sp.id, date: dIn.value, time: tIn.value, county: cSel.value, notes: notes.value.trim(), photo: pendingPhoto || null, created: h.created || Date.now()};
    for(const k of sp.fields){ const val = inputs[k] && inputs[k].value; if(val !== "" && val != null) rec[k] = inputs[k].type === "number" ? +val : val; }
    if(sp.big){ rec.reported = inputs.reported.checked; rec.confirmation = inputs.confirmation.value.trim(); }
    if(keepSpot.checked){ rec.spot = h.spot || (S.gps ? {lat: S.lat, lon: S.lon} : null); }
    try{ await putHarvest(rec); }catch(err){ toast("Couldn't save. Is storage full?"); return; }
    photoURLs.delete(rec.id);
    closeSheet(); await renderLog();
    if(sp.big && !rec.reported) openReportNudge(rec); else openHarvest(rec);
  };
}
function openReportNudge(h){
  const b = openSheet("Report your " + SP[h.species].short.toLowerCase());
  b.append(el("div","big","Report before you skin it"));
  b.append(el("p",null,"NC requires deer, bear and turkey to be reported before the animal is skinned, quartered, left unattended or given away, and no later than noon the next day."));
  b.append(reportCard());
  const done = el("button","btn block","I'll mark it reported later"); done.onclick = () => openHarvest(h); b.append(done);
}
async function shrinkPhoto(file){
  const bmp = await createImageBitmap(file, {imageOrientation: "from-image"}).catch(() => createImageBitmap(file));
  const max = 1800, k = Math.min(1, max/Math.max(bmp.width, bmp.height));
  const c = document.createElement("canvas"); c.width = Math.round(bmp.width*k); c.height = Math.round(bmp.height*k);
  c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise(res => c.toBlob(res, "image/jpeg", 0.86)); // re-encoding drops EXIF, including GPS
}
function openHarvest(h){
  const sp = SP[h.species], b = openSheet(sp ? sp.short : "Harvest");
  const u = photoURL(h);
  if(u){ const im = el("div","hero"); im.style.backgroundImage = `url("${u}")`; b.append(im); }
  const c = el("div","card");
  c.append(el("div","big",sp ? sp.name : h.species), el("div","mid",statLine(h) || " "), el("div","sub",`${fmtDY(h.date)}${h.time ? " · " + h.time : ""} · ${h.county} County`));
  if(h.notes) c.append(el("p",null,h.notes));
  if(sp && sp.big) c.append(el("span","pill "+(h.reported ? "ok" : "warn"), h.reported ? `Reported${h.confirmation ? " · #" + h.confirmation : ""}` : "Not marked reported"));
  if(h.spot) c.append(el("div","fine mono",`Spot (private): ${h.spot.lat.toFixed(5)}, ${h.spot.lon.toFixed(5)}`));
  b.append(c);
  const tc = el("button","btn primary block","🏆 Make a trophy card"); tc.onclick = () => trophy(h); b.append(tc);
  const r = el("div","row");
  const ed = el("button","btn","Edit"); ed.onclick = () => openHarvestForm(h);
  const del = el("button","btn","Delete");
  let armed = false;
  del.onclick = async () => { if(!armed){ armed = true; del.textContent = "Tap again to delete"; del.className = "btn danger"; return; } await delHarvest(h.id); photoURLs.delete(h.id); closeSheet(); renderLog(); toast("Deleted"); };
  r.append(ed, del); b.append(r);
}

/* trophy card */
async function trophy(h){
  const sp = SP[h.species], b = openSheet("Trophy card");
  const c = document.createElement("canvas"); c.width = 1080; c.height = 1350; c.className = "card-preview"; b.append(c);
  const opt = el("label","row"); const cb = el("input"); cb.type = "checkbox"; cb.checked = true; cb.style.width = "26px"; cb.style.height = "26px"; opt.append(cb, " Show county on the card"); b.append(opt);
  const r = el("div","row");
  const share = el("button","btn primary","Share"); const dl = el("a","btn","Save image");
  r.append(share, dl); b.append(r);
  b.append(el("p","fine","Built fresh from your photo, so the card carries no hidden GPS data from the original."));
  try{ await document.fonts.load("800 120px 'Saira Extra Condensed'"); await document.fonts.load("600 40px 'Barlow'"); }catch(e){}
  let img = null;
  if(h.photo){ img = await createImageBitmap(h.photo); }
  else { const md = await media(sp); if(md.img){ img = await new Promise(res => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => res(i); i.onerror = () => res(null); i.src = md.img; }); } }
  async function draw(){
    const g = c.getContext("2d"), W = c.width, H = c.height;
    g.fillStyle = "#16130e"; g.fillRect(0, 0, W, H);
    if(img){ const iw = img.width, ih = img.height, k = Math.max(W/iw, H/ih); g.drawImage(img, (W - iw*k)/2, (H - ih*k)/2, iw*k, ih*k); }
    let gr = g.createLinearGradient(0, H*0.45, 0, H); gr.addColorStop(0, "rgba(10,8,5,0)"); gr.addColorStop(0.55, "rgba(10,8,5,.78)"); gr.addColorStop(1, "rgba(10,8,5,.94)");
    g.fillStyle = gr; g.fillRect(0, 0, W, H);
    gr = g.createLinearGradient(0, 0, 0, 180); gr.addColorStop(0, "rgba(10,8,5,.6)"); gr.addColorStop(1, "rgba(10,8,5,0)"); g.fillStyle = gr; g.fillRect(0, 0, W, 180);
    g.fillStyle = "#ff6b1a"; g.fillRect(0, 0, W, 16);
    g.font = "800 54px 'Saira Extra Condensed', sans-serif"; g.textBaseline = "top";
    g.fillStyle = "#f3ede1"; g.fillText("HUNT", 56, 52); const hw = g.measureText("HUNT ").width; g.fillStyle = "#ff6b1a"; g.fillText("HERO", 56 + hw, 52);
    g.textBaseline = "alphabetic";
    const name = (sp ? sp.name : h.species).toUpperCase();
    let fs = 150; g.font = `800 ${fs}px 'Saira Extra Condensed', sans-serif`;
    while(g.measureText(name).width > W - 112 && fs > 70){ fs -= 6; g.font = `800 ${fs}px 'Saira Extra Condensed', sans-serif`; }
    g.fillStyle = "#ffffff"; g.fillText(name, 56, H - 300);
    g.fillStyle = "#ff6b1a"; g.fillRect(56, H - 272, 140, 10);
    g.font = "600 46px 'Barlow', sans-serif"; g.fillStyle = "#f3ede1";
    const stats = statLine(h); if(stats) g.fillText(stats, 56, H - 196, W - 112);
    g.font = "500 38px 'Barlow', sans-serif"; g.fillStyle = "#cfc4ad";
    const when = parseDay(h.date).toLocaleDateString([], {month:"long", day:"numeric", year:"numeric"});
    g.fillText([when, cb.checked ? `${h.county} County, NC` : "North Carolina"].join("  ·  "), 56, H - 130, W - 112);
    if(S.hunter){ g.font = "700 38px 'Barlow', sans-serif"; g.fillStyle = "#ffffff"; g.fillText(S.hunter, 56, H - 74, W - 112); }
    g.font = "500 26px 'IBM Plex Mono', monospace"; g.fillStyle = "#b3a891"; g.textAlign = "right";
    g.fillText("grittyhubby.github.io/hunt-hero", W - 56, H - 40); g.textAlign = "left";
  }
  await draw();
  const refresh = () => { try{ dl.href = c.toDataURL("image/jpeg", 0.9); }catch(e){ dl.removeAttribute("href"); } dl.download = `hunt-hero-${h.species}-${h.date}.jpg`; };
  refresh();
  cb.onchange = async () => { await draw(); refresh(); };
  share.onclick = async () => {
    try{
      const blob = await new Promise(res => c.toBlob(res, "image/jpeg", 0.9));
      const file = new File([blob], `hunt-hero-${h.species}-${h.date}.jpg`, {type: "image/jpeg"});
      if(navigator.canShare && navigator.canShare({files: [file]})) await navigator.share({files: [file], title: "Hunt Hero", text: `${sp ? sp.name : ""} · ${statLine(h)}`});
      else { dl.click(); toast("Saved. Share it from your photos."); }
    }catch(e){ if(e.name !== "AbortError") toast("Couldn't share; use Save image instead"); }
  };
}

/* backup / restore */
const blobToData = b => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });
async function exportLog(){
  const list = await allHarvests();
  const out = [];
  for(const h of list){ const c = Object.assign({}, h); if(h.photo) c.photo = await blobToData(h.photo); out.push(c); }
  const blob = new Blob([JSON.stringify({app: "hunt-hero", version: 1, exported: new Date().toISOString(), harvests: out})], {type: "application/json"});
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `hunt-hero-backup-${isoDay(new Date())}.json`;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  toast(`Backed up ${list.length} harvest${list.length === 1 ? "" : "s"}`);
}
$("importInput").onchange = async e => {
  const file = e.target.files && e.target.files[0]; e.target.value = ""; if(!file) return;
  try{
    const j = JSON.parse(await file.text());
    if(j.app !== "hunt-hero" || !Array.isArray(j.harvests)) throw new Error("bad");
    let n = 0;
    for(const h of j.harvests){ if(!h.id || !SP[h.species]) continue; if(typeof h.photo === "string"){ h.photo = await (await fetch(h.photo)).blob(); } await putHarvest(h); n++; }
    photoURLs.clear(); renderLog(); toast(`Restored ${n} harvest${n === 1 ? "" : "s"}`);
  }catch(err){ toast("That file isn't a Hunt Hero backup"); }
};

/* ---------- SOS ---------- */
let geoWatch = null, lastFix = null;
function stopGeoWatch(){ if(geoWatch != null){ navigator.geolocation.clearWatch(geoWatch); geoWatch = null; } }
function dms(v, pos, neg){ const a = Math.abs(v), d = Math.floor(a), mf = (a - d)*60, m = Math.floor(mf), s = ((mf - m)*60).toFixed(1); return `${d}°${m}′${s}″${v >= 0 ? pos : neg}`; }
function renderSOS(){
  const v = $("v-sos"); v.textContent = "";
  const call = el("a","btn danger block","📞 Call 911"); call.href = "tel:911"; call.style.fontSize = "22px"; call.style.minHeight = "64px";
  v.append(call);
  v.append(el("div","fine","If a call won't connect, try texting 911 (available in many NC counties), or move to higher ground for signal."));
  const loc = el("div","card"); loc.append(el("div","state","Your position"));
  const co = el("div","coords","Finding you…"), meta = el("div","sub mono"), dm = el("div","sub mono");
  loc.append(co, dm, meta);
  const r = el("div","row");
  const cp = el("button","btn","Copy"), sh = el("button","btn","Share location");
  r.append(cp, sh); loc.append(r);
  v.append(loc);
  const txt = () => lastFix ? `${lastFix.lat.toFixed(5)}, ${lastFix.lon.toFixed(5)}` : "";
  cp.onclick = async () => { if(!lastFix) return; try{ await navigator.clipboard.writeText(txt()); toast("Copied"); }catch(e){ toast(txt()); } };
  sh.onclick = async () => { if(!lastFix) return; const t = `I need help. My location: ${txt()} https://maps.google.com/?q=${lastFix.lat},${lastFix.lon}`; try{ if(navigator.share) await navigator.share({text: t}); else { await navigator.clipboard.writeText(t); toast("Copied message"); } }catch(e){} };
  if(navigator.geolocation){
    stopGeoWatch();
    geoWatch = navigator.geolocation.watchPosition(p => {
      lastFix = {lat: p.coords.latitude, lon: p.coords.longitude};
      co.textContent = txt(); dm.textContent = `${dms(lastFix.lat,"N","S")}  ${dms(lastFix.lon,"E","W")}`;
      meta.textContent = `±${Math.round(p.coords.accuracy)} m` + (p.coords.altitude != null ? ` · elev ${Math.round(p.coords.altitude*3.281)} ft` : "") + ` · ${fmtT(new Date())}`;
    }, err => { co.textContent = err.code === 1 ? "Location permission denied" : "No GPS fix yet"; meta.textContent = "Allow location for this site in your browser settings."; }, {enableHighAccuracy: true, maximumAge: 5000, timeout: 30000});
  } else co.textContent = "Location not available in this browser";

  const g = el("div","sosgrid");
  const wb = el("button","sosbtn whistle"); wb.append(el("i",null,"📣"), "Whistle", el("small",null,"3 blasts = distress"));
  const sb = el("button","sosbtn strobe"); sb.append(el("i",null,"💡"), "Strobe", el("small",null,"Screen + flashlight"));
  wb.onclick = () => { whistleOn ? stopWhistle() : startWhistle(); wb.classList.toggle("on", whistleOn); };
  wb.classList.toggle("on", whistleOn);
  sb.onclick = startStrobe;
  g.append(wb, sb); v.append(g);
  v.append(el("div","fine","Three of anything (blasts, flashes, shots) is the universal distress signal. Turn your volume all the way up. The phone flashlight works on most Android phones; on iPhone the screen strobes instead. The strobe flashes twice per second."));

  const lost = el("div","card"); lost.append(el("div","mid","If you're lost or hurt"));
  const ul = el("ul"); for(const t of ["Stop. Stay put once you know you're lost; searchers find people who stay still much faster.","Call or text 911 and give the coordinates above. Then save battery: lower screen brightness and close other apps.","Make yourself visible: hunter orange up high, a fire if it's safe, and the whistle every few minutes.","Get out of the wind and off the cold ground. Hypothermia is the real danger on a mountain night, even in fall."]) ul.append(el("li",null,t));
  lost.append(ul); v.append(lost);
  const bear = el("div","card"); bear.append(el("div","mid","Black bear encounter"));
  const ul2 = el("ul"); for(const t of ["Don't run. Stand tall, talk firmly, and back away slowly, giving the bear an escape route.","Have bear spray out and ready; it's the most effective deterrent.","If a black bear attacks, fight back hard, aiming at the face and nose. Don't play dead with a black bear.","Never get between a sow and her cubs."]) ul2.append(el("li",null,t));
  bear.append(ul2); v.append(bear);
}
let whistleOn = false, actx = null, wTimer = null, wakeLock = null;
async function keepAwake(on){ try{ if(on && "wakeLock" in navigator && !wakeLock){ wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => wakeLock = null); } else if(!on && wakeLock){ await wakeLock.release(); wakeLock = null; } }catch(e){} }
function blastPattern(){
  const t0 = actx.currentTime + 0.05;
  for(let i = 0; i < 3; i++){
    const o = actx.createOscillator(), g = actx.createGain(), s = t0 + i*1.2;
    o.type = "square"; o.frequency.value = 3150;
    g.gain.setValueAtTime(0, s); g.gain.linearRampToValueAtTime(0.9, s + 0.02); g.gain.setValueAtTime(0.9, s + 0.75); g.gain.linearRampToValueAtTime(0, s + 0.8);
    o.connect(g).connect(actx.destination); o.start(s); o.stop(s + 0.82);
  }
}
function startWhistle(){
  try{ actx = actx || new (window.AudioContext || window.webkitAudioContext)(); actx.resume(); }catch(e){ toast("Sound isn't available"); return; }
  whistleOn = true; blastPattern(); wTimer = setInterval(blastPattern, 6000); keepAwake(true);
}
function stopWhistle(){ whistleOn = false; clearInterval(wTimer); if(!strobeOn) keepAwake(false); }
let strobeOn = false, sTimer = null, torchTrack = null;
async function startStrobe(){
  strobeOn = true; const L = $("strobe"); L.hidden = false; L.classList.remove("dark"); keepAwake(true);
  try{ if(navigator.mediaDevices && navigator.mediaDevices.getUserMedia){
    const st = await navigator.mediaDevices.getUserMedia({video: {facingMode: "environment"}});
    const tr = st.getVideoTracks()[0], caps = tr.getCapabilities ? tr.getCapabilities() : {};
    if(caps.torch) torchTrack = tr; else st.getTracks().forEach(t => t.stop());
  } }catch(e){}
  let on = true;
  sTimer = setInterval(() => { on = !on; L.classList.toggle("dark", !on); if(torchTrack) torchTrack.applyConstraints({advanced: [{torch: on}]}).catch(() => {}); }, 250);
}
function stopStrobe(){
  strobeOn = false; clearInterval(sTimer); $("strobe").hidden = true;
  if(torchTrack){ torchTrack.applyConstraints({advanced: [{torch: false}]}).catch(() => {}); torchTrack.stop(); torchTrack = null; }
  if(!whistleOn) keepAwake(false);
}
$("strobeStop").onclick = stopStrobe;
document.addEventListener("visibilitychange", () => { if(document.visibilityState === "visible" && (whistleOn || strobeOn)) keepAwake(true); });

/* ---------- install as an app ---------- */
const VIEWS = ["today","species","log","sos"];
const STANDALONE = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
let installEvt = null;
if("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")){
  navigator.serviceWorker.register("sw.js").catch(() => {});
}
// installed apps ask Chrome to protect the harvest log from automatic storage cleanup
if(STANDALONE && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
window.addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; renderInstall(); });
window.addEventListener("appinstalled", () => { installEvt = null; renderInstall(); toast("Installed. Hunt Hero is on your home screen."); });
function renderInstall(){
  const slot = $("installSlot"); slot.textContent = "";
  if(STANDALONE || current !== "today") return;
  if(Date.now() < load("hh_install_snooze", 0)) return;
  if(!installEvt && !IOS) return;
  const c = el("div","card install");
  const img = el("img"); img.src = "icons/icon-192.png"; img.alt = "";
  const t = el("div"); t.append(el("div","t","Put Hunt Hero on your home screen"),
    el("div","sub", IOS ? "In Safari, tap Share (the square with the arrow), then Add to Home Screen." : "Opens like an app, and the log, seasons and SOS work with no signal."));
  const r = el("div","row");
  if(installEvt){
    const go = el("button","btn primary","Install");
    go.onclick = async () => { const ev = installEvt; installEvt = null; ev.prompt(); try{ await ev.userChoice; }catch(e){} renderInstall(); };
    r.append(go);
  }
  const no = el("button","btn","Not now");
  no.onclick = () => { save("hh_install_snooze", Date.now() + 30*DAYMS); renderInstall(); };
  r.append(no);
  c.append(img, t, r); slot.append(c);
}
window.addEventListener("offline", () => toast("You're offline. Legal light, seasons, your log and SOS still work."));
window.addEventListener("hashchange", () => { const h = location.hash.slice(1); if(VIEWS.includes(h) && h !== current) show(h); });

/* ---------- boot ---------- */
saveSettings();
show(VIEWS.includes(location.hash.slice(1)) ? location.hash.slice(1) : "today");
setInterval(() => { if(current === "today" && $("sheet").hidden && document.visibilityState === "visible") renderToday(); }, 60000);
