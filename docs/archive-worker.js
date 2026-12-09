"use strict";

// Used by both the HTTP service and the downloadable yearbook.
function aliasForm(value) {
  // Some tournament listings escape apostrophes. The # in that spelling is part of the name.
  const input=String(value??"").trim().replace(/&#(?:0*39|x0*27);/gi,"'");
  const ascii=/^[\x00-\x7f]*$/.test(input);
  const raw=ascii?input:input.normalize("NFKC");
  const full=raw.toLowerCase().replace(/\s*#\s*/,"#");
  const tag=full.indexOf("#");
  const name=tag<0?full:(full.slice(0,tag).trim() || full);
  const base=ascii?name:name.normalize("NFKD")
    .replace(/\p{M}/gu,"").replace(/ß/g,"ss").replace(/ø/g,"o").replace(/ł/g,"l");
  const words=base.match(/[\p{L}\p{N}]+/gu)||[];
  // Tournament signups may add a team tag that the game name omits.
  const tagged=/^(?:[A-Z0-9]{2,5}\s+|\[[^\]]{1,15}\]\s*|[^|]{1,15}\|\s*)/.test(raw);
  return {full,words,compact:words.join(""),withoutTeam:tagged?words.slice(1).join(""):""};
}

function aliasScore(needle,alias) {
  if(needle.full && needle.full===alias.full)return 0;
  if(!needle.compact || !alias.compact)return Infinity;
  if(needle.compact===alias.compact)return 1;
  if(alias.words.includes(needle.compact))return 2;
  if(alias.compact.startsWith(needle.compact))return 3;
  if(alias.compact.includes(needle.compact))return 4;
  if(needle.withoutTeam.length>=3 && (needle.withoutTeam===alias.compact || needle.withoutTeam===alias.withoutTeam))return 5;
  if(needle.compact.length>=3 && alias.words.length>=3 && alias.words.map(w=>w[0]).join("")===needle.compact)return 6;
  if(needle.words.length>1){
    const words=alias.words;
    let pos=0;
    for(const word of needle.words){
      while(pos<words.length && !words[pos].startsWith(word))pos++;
      if(pos===words.length)return Infinity;
      pos++;
    }
    return 7;
  }
  return Infinity;
}

function prepareDirectory(directory){
  for(const person of directory.people)person.forms=person.aliases.map(aliasForm);
  return directory;
}

const searchCollator=new Intl.Collator("en");
const searchBucketCount=512;
function pairBucket(text,i){
  return (Math.imul(text.charCodeAt(i),131)^text.charCodeAt(i+1)) & (searchBucketCount-1);
}
function queryBucket(needle,sizes,isCached){
  // Every eligible spelling contains these letters, even when the query carries
  // a different team tag. Single-letter words can match nonadjacent initials.
  const words=needle.withoutTeam.length>=3 ? needle.words.slice(1) : needle.words;
  let best=null, cached=null;
  for (const word of words) for(let i=1;i<word.length;i++){
    const slot=pairBucket(word,i-1);
    if(!sizes[slot]) return slot;
    if(best===null || sizes[slot]<sizes[best]) best=slot;
    if(isCached?.(slot) && (cached===null || sizes[slot]<sizes[cached])) cached=slot;
  }
  return cached ?? best;
}
function findPlayers(directory,{q="",year="",event="",offset=0,limit=30}={}){
  const needle=aliasForm(q);
  if(!needle.full && !event)return {rows:[],total:0};
  const buckets=Array.from({length:8},()=>[]);
  let total=0;
  for(const p of directory.people){
    if(year && year!==p.year)continue;
    const appearance=event ? p.entries.find(e=>directory.events[e[0]].key===event) : p.entries[0];
    if(!appearance)continue;
    // The first appearance is the latest. A direct name match shows the
    // tournament where that spelling was used, even after a player rename.
    let score=Infinity, aliasIndex=appearance[2];
    if(needle.full){
      for(let i=0;i<p.forms.length;i++){
        const rank=aliasScore(needle,p.forms[i]);
        if(rank<score){score=rank;aliasIndex=i;}
      }
      if(!Number.isFinite(score))continue;
    }else score=0;
    const ref=event ? appearance : p.entries.find(e=>e[2]===aliasIndex)||appearance;
    buckets[score].push({p,ref,name:p.aliases[aliasIndex]});
    total++;
  }
  const compare=(a,b)=>(event&&!needle.full?(a.ref[5]??Infinity)-(b.ref[5]??Infinity):0)||
    b.p.count-a.p.count||b.p.year.localeCompare(a.p.year)||searchCollator.compare(a.name,b.name)||a.p.key.localeCompare(b.p.key);
  const rows=[];
  for (const bucket of buckets) {
    if (offset>=bucket.length) { offset-=bucket.length;continue; }
    bucket.sort(compare);
    for (const {p,ref,name} of bucket.slice(offset,offset+limit-rows.length)) {
      const t=directory.events[ref[0]];
      rows.push({key:p.key,name,event:t.name,date:t.date,year:p.year,
        enteredAs:name===p.aliases[ref[2]]?null:p.aliases[ref[2]],legend:ref[3]||null,count:p.count,entryOnly:!!ref[4],place:ref[5]||null});
    }
    if (rows.length>=limit) break;
    offset=0;
  }
  return {total,rows};
}

function makeTournamentSeason(person,events){
  const timestamps=events.map(e=>Date.parse(e.sourceFetchedAt)).filter(Number.isFinite);
  return {archive:true,key:person.key,name:events[0]?.player||Array.from(person.aliases)[0],year:person.year,
    scope:events.length+(events.length===1?" tournament":" tournaments"),events,
    refreshedAt:events.length && timestamps.length===events.length?new Date(Math.max(...timestamps)).toISOString():person.refreshedAt,
    indexedAt:person.refreshedAt,stale:!!person.stale};
}

function assembleSeason(person, entries, project){
  const events=[], registrations=[];
  for(const {t,id} of entries){
    if(t.players[id].registrationOnly){
      registrations.push({title:t.name,date:String(t.date).slice(0,10),url:t.source?.url||null});
    }else{
      events.push({...project(t,id,{field:t.field,fieldSource:t.fieldSource,set:t.set,city:t.city,
        country:t.country,url:t.source?.url,decklist:t.players[id].decklist}),sourceFetchedAt:t.source?.fetchedAt || null});
    }
  }
  return {...makeTournamentSeason(person,events),registrations};
}

if(typeof module!=="undefined"&&module.exports){
  module.exports={prepareDirectory,findPlayers,aliasForm,aliasScore,assembleSeason,pairBucket,queryBucket,searchBucketCount};
}

"use strict";

const OUTCOMES = {PLAYER_1_WIN:"W",PLAYER_2_WIN:"L",DRAW:"D",INTENTIONAL_DRAW:"ID",BYE:"B"};
const isInt = (value) => Number.isSafeInteger(value) && value >= 0;
const asText = (value) => typeof value === "string" && value.trim() ? value.trim() : null;
const validNumber = (value) => Number.isFinite(value) ? value : null;
const positive = (value) => Number.isSafeInteger(value) && value > 0 ? value : null;
const eventDate = (value) => {
  const day = asText(value)?.slice(0,10);
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const parsed = new Date(day);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === day ? day : null;
};
const sourceLabel = (tournament) => asText(tournament.source?.provider) || "Analyzer";
const eventKey = (tournament) => sourceLabel(tournament) + ":" + String(tournament.id);
const isTeamEvent = event => [event.format,event.category,event.title].some(value=>
  /\b(?:teams?|two[ -]headed|[2-9]\s*v(?:s\.?)?\s*[2-9])\b/i.test(value || ""));

function checkTournament(tournament) {
  if (!tournament || !(asText(tournament.id) || isInt(tournament.id)) || !eventDate(tournament.date) ||
      !tournament.players || Array.isArray(tournament.players) || typeof tournament.players !== "object" ||
      !Array.isArray(tournament.rounds) || tournament.rounds.some(round => !Array.isArray(round?.matches))) {
    throw new Error("The file must contain a normalized tournament with an ID, date, players, and rounds.");
  }
  return tournament;
}

function readDeck(deck) {
  const name = asText(deck?.name);
  if (!name) return null;
  return {name,id:asText(deck.cardId),domains:Array.isArray(deck.domains) ? deck.domains.filter(asText) : []};
}

function projectTournament(tournament, id, overlay = {}, indexedRows) {
  const player = Object.hasOwn(tournament.players,id) && tournament.players[id];
  if (!player) throw new Error("The selected player is missing from this tournament.");
  const matchIds = new Set();
  const matches = [];
  const standings = [];
  const key = eventKey(tournament);
  const namespace = tournament.source?.upstreamProvider || (sourceLabel(tournament) === "BOUNDRIFT" ? null : sourceLabel(tournament));
  const canonicalSource = sourceLabel(tournament);
  const playerNamespace=tournament.source?.playerIdNamespace;
  const rivalNamespace=playerNamespace ? canonicalSource+"/"+playerNamespace :
    canonicalSource==="BOUNDRIFT" && ["uvs","playriftbound"].includes(namespace) ? "BOUNDRIFT/boundrift-player" : key;
  for (const round of (indexedRows ? indexedRows.rounds.get(id) || [] : tournament.rounds)) {
    const sourceStanding = Array.isArray(round.standings) && round.standings.find(s => String(s?.playerId) === id);
    if (sourceStanding && positive(sourceStanding.rank)) {
      standings.push({round:round.number,phase:round.phase?.name || "Phase",type:round.phase?.type,rank:sourceStanding.rank,points:validNumber(sourceStanding.matchPoints)});
    }
    for (const match of round.matches) {
      if (!match || !Object.hasOwn(OUTCOMES,match.result)) continue;
      const first = match.player1?.id != null && String(match.player1.id) === id;
      const second = match.player2?.id != null && String(match.player2.id) === id;
      if (!first && !second) continue;
      const roundKey = round.id ?? (String(round.phase?.name) + ":" + String(round.number ?? tournament.rounds.indexOf(round)));
      const matchKey = String(roundKey) + ":" + String(match.id ?? (String(match.player1?.id) + "/" + String(match.player2?.id)));
      if (matchIds.has(matchKey) || (match.result === "BYE" && !first)) continue;
      matchIds.add(matchKey);
      const own = first ? match.player1 : match.player2;
      const rival = first ? match.player2 : match.player1;
      if (!rival && match.result !== "BYE") continue;
      let result = OUTCOMES[match.result];
      if (!first && (result === "W" || result === "L")) result = result === "W" ? "L" : "W";
      const wins = first ? match.games?.player1Wins : match.games?.player2Wins;
      const losses = first ? match.games?.player2Wins : match.games?.player1Wins;
      matches.push({
        round:positive(round.number), phase:asText(round.phase?.name), type:asText(round.phase?.type), result,
        table:positive(match.tableNumber), ownDeck:readDeck(own.deck) || readDeck(player.deck),
        rival:asText(rival?.name)||asText(tournament.players[rival?.id]?.name), rivalId:rival?.id != null ? rivalNamespace + ":" + String(rival.id) : null,
        rivalDeck:readDeck(rival?.deck)||readDeck(tournament.players[rival?.id]?.deck), rating:validNumber(own.elo ?? player.elo),
        rivalRating:validNumber(rival?.elo ?? tournament.players[rival?.id]?.elo),
        games:isInt(wins) && isInt(losses) ? [wins,losses,isInt(match.games?.draws) ? match.games.draws : null] : null
      });
    }
  }
  const last = Array.isArray(tournament.standings) ? tournament.standings : [];
  const finalStanding = indexedRows ? indexedRows.standings.get(id) : last.find(s => String(s?.playerId) === id);
  const registered = positive(overlay.field) ?? positive(tournament.field) ?? (last.length && positive(finalStanding?.rank) && last.length >= finalStanding.rank ? last.length : null);
  const lat=validNumber(overlay.latitude ?? tournament.latitude ?? tournament.location?.latitude);
  const lon=validNumber(overlay.longitude ?? tournament.longitude ?? tournament.location?.longitude);
  const point=lat!=null && lon!=null && Math.abs(lat)<=90 && Math.abs(lon)<=180?{latitude:lat,longitude:lon}:{};
  const deck = readDeck(player.deck);
  if (deck && Array.isArray(overlay.domains)) deck.domains = overlay.domains.filter(asText);
  return {
    key,id:String(tournament.id),player:asText(player.name) || id,
    title:asText(overlay.title) || asText(tournament.name) || "Event " + tournament.id,
    date:eventDate(overlay.date) || eventDate(tournament.date),place:tournament.resultsFinal===false ? null : positive(player.finalStanding) ?? positive(finalStanding?.rank),field:registered,
    fieldSource:asText(overlay.fieldSource) || asText(tournament.fieldSource) || (registered ? "players in the standings" : null),
    set:asText(overlay.set)||asText(tournament.set),format:asText(overlay.format) || asText(tournament.format),category:asText(overlay.category) || asText(tournament.category),
    ...point,region:asText(tournament.region),city:asText(overlay.city)||asText(tournament.city),country:asText(overlay.country)||asText(tournament.country),store:asText(overlay.store)||asText(tournament.store),
    deck,decklist:overlay.decklist || null,
    points:validNumber(finalStanding?.matchPoints),omw:validNumber(finalStanding?.opponentMatchWinPct ?? player.opponentMatchWinPct),
    gw:validNumber(finalStanding?.gameWinPct),ogw:validNumber(finalStanding?.opponentGameWinPct),
    rating:validNumber(player.elo),peak:validNumber(player.peakElo),ratingSource:canonicalSource + (namespace ? " / " + namespace : ""),
    source:canonicalSource === "BOUNDRIFT" ? "BoundRift" + (namespace ? " · " + namespace : "") : canonicalSource === "ELOSHOWDOWN" ? "EloShowdown" : asText(tournament.source?.provider) || "Tournament file",
    sourceUrls:Array.isArray(tournament.source?.additionalSources)?tournament.source.additionalSources.filter(asText):[],
    url:asText(player.resultSource) || asText(overlay.url) || asText(tournament.source?.url) || (canonicalSource === "BOUNDRIFT" && /^\d+$/.test(String(tournament.id)) ? "https://boundrift.com/events/" + tournament.id : null),
    published:publishedRecord(finalStanding?.record ?? player.finalRecord),
    matches,standings
  };
}

const empty = () => ({W:0,L:0,D:0,ID:0,B:0});
function count(matches) {
  const record=empty();
  for (const match of matches) if (Object.hasOwn(record,match.result)) record[match.result]++;
  return record;
}
function publishedRecord(raw) {
  const W=raw?.W ?? raw?.wins;
  const L=raw?.L ?? raw?.losses;
  const D=raw?.D ?? raw?.draws;
  return [W,L,D].every(isInt) ? {W,L,D} : null;
}

function sumPublished(events) {
  const records=events.map(event=>publishedRecord(event.published)).filter(Boolean);
  const sum=records.reduce((total,row)=>({W:total.W+row.W,L:total.L+row.L,D:total.D+row.D}),{W:0,L:0,D:0});
  return {...sum,events:records.length};
}
const isPlayed = (match) => match.result === "W" || match.result === "L" || match.result === "D";
const playedCount = (stats) => stats.W + stats.L + stats.D;
const rate = (stats) => playedCount(stats) ? stats.W / playedCount(stats) : null;
const cleanLegend = (name) => String(name || "").normalize("NFKC").toLowerCase().replace(/[—–,]|\s-\s/g," ").replace(/\s+/g," ").trim();
function sameDeck(a,b) {
  if(!a || !b)return false;
  if(a.id && a.id===b.id)return true;
  const name=cleanLegend(a.name);
  return Boolean(name && name===cleanLegend(b.name));
}
const shortLegend = (name) => String(name ?? "").split(/,| — /)[0].trim();
const lastOf = (array) => array[array.length - 1];

function groupBy(items, key) {
  const result = new Map();
  for (const item of items) {
    const value = key(item);
    if (value == null || value === "") continue;
    if (!result.has(value)) result.set(value,[]);
    result.get(value).push(item);
  }
  return result;
}

function groups(items, key, label = (value) => value) {
  return [...groupBy(items,key)].map(([value,list])=>({value,label:label(value,list),length:list.length,items:list}))
    .sort((a,b)=>b.length-a.length || String(a.label).localeCompare(String(b.label),"en"));
}

function streak(matches, qualifier) {
  let current = [];
  let best = [];
  for (const match of matches) {
    const previous=lastOf(current);
    if(previous && (previous.phase!==match.phase || match.round!==previous.round+1))current=[];
    if (positive(match.round) && qualifier(match)) {
      current.push(match);
      if (current.length > best.length) best = [...current];
    } else {
      current = [];
    }
  }
  return best;
}

function recovery(matches, after) {
  return matches.flatMap((match,index) => match.result === after && matches[index+1] ? [matches[index+1]] : []);
}

function bestRecovery(events) {
  let best = null;
  for (const event of events) {
    const list = event.matches.filter(isPlayed);
    for (let split=1; split<list.length-1; split++) {
      const first = count(list.slice(0,split));
      const last = count(list.slice(split));
      if (first.L <= first.W || last.W <= last.L || first.L < 2) continue;
      const gain = (last.W-last.L) * 2 + first.L-first.W;
      if (!best || gain > best.gain) best={event,first,last,gain,after:list[split-1].round};
    }
  }
  return best;
}

function cohort(events) {
  return events.filter(event=>event.place && event.field && event.place<=event.field)
    .sort((a,b)=>a.place/a.field-b.place/b.field || a.place-b.place);
}

// A published category takes priority over an inferred title on private imports.
function majorKind(event) {
  const title = String(event.title || "");
  if (isTeamEvent(event) || /pre[ -]*(?:regional|rq|rc)|showdown|side[ -]*event|last[ -]chance|\bLCQ\b|\btrial\b/i.test(title+" "+(event.category || ""))) return null;
  const category = String(event.category || "").trim();
  if (category) return /^(regional qualifier|RQ)$/i.test(category) ? "RQ" :
    /^(regional championship|RC)$/i.test(category) ? "RC" : null;
  if (/\b(?:regional qualifier|RQ)\b/i.test(title)) return "RQ";
  if (/\b(?:regional championship|RC)\b/i.test(title)) return "RC";
  return null;
}

function hasResult(event) {
  return !event.registrationOnly && (positive(event.place) || event.matches.some(m=>isPlayed(m) || m.result==="ID") ||
    (publishedRecord(event.published) && playedCount(event.published)>0));
}

function majorCredit(place) {
  if (place===1) return 1;
  if (place<=8) return .94;
  if (place<=16) return .82;
  if (place<=32) return .68;
  if (place<=64) return .56;
  if (place<=128) return .30;
  return 0;
}

function seasonTitle(p, majors, topFinishes, championships) {
  const main=p.legends[0], known=p.legends.reduce((n,g)=>n+g.length,0);
  const local=p.events.filter(e=>e.store && !majorKind(e));
  const topEight=topFinishes.filter(e=>e.place<=8);
  if(topEight.length>=2) return ["The Crownseeker","You made the Top 8 at "+topEight.length+" separate Regional Qualifiers or Championships."];
  if(championships.length) return ["The Rift Envoy","You played in the main event at "+championships[0].title+"."];
  if(main && known>=3 && main.length>=known*.7) return ["The Oathbound","You chose "+shortLegend(main.label)+" at "+main.length+" of the "+known+" tournaments that listed your Legend."];
  if(p.legends.length>=4 && p.switches>=2) return ["The Shifting Blade","You played "+p.legends.length+" different Legends and switched "+p.switches+" times between consecutive tournaments. We count a switch when both tournaments list your Legend and began on different dates."];
  const jointLeaders=main ? p.legends.filter(g=>g.length===main.length).length : 0;
  if(known>=6 && jointLeaders>=3) return ["The Many-Faced Sentinel","You played "+jointLeaders+" Legends equally often. Each was your pick at "+main.length+" of the "+known+" tournaments that listed your Legend."];
  if(p.streak.length>=5) return ["The Unbroken Spear","You won "+p.streak.length+" matches in a row at "+p.streak[0].event.title+"."];
  if(topFinishes.length) return ["The Crestbearer","You made the Top 64 at "+topFinishes[0].title+"."];
  if(majors.length>=3) return ["The Horizon Walker","You played in "+majors.length+" Regional Qualifiers or Championships."];
  if(p.stores[0]?.length>=3 && p.stores[0].length>=p.events.length*.6) return ["The Hall Warden","You played "+p.stores[0].length+" of your "+p.events.length+" tournaments at "+p.stores[0].label+"."];
  const localWin=local.find(e=>e.place===1 && !isTeamEvent(e));
  if(localWin) return ["The Ember Crown","You took first place at "+localWin.title+"."];
  if(p.stores.length>=3) return ["The Wandering Blade","You played at "+p.stores.length+" different venues this season."];
  if(p.streak.length>=3) return ["The Emberblade","You won "+p.streak.length+" matches in a row at "+p.streak[0].event.title+"."];
  if(p.events.length>=3) return ["The Wayfarer","You played in "+p.events.length+" tournaments this season."];
  return ["The First Spark","Your season includes "+p.events.length+" "+(p.events.length===1?"tournament.":"tournaments.")];
}

function seasonTags(solo, majors, championships, topFinishes, mirrors) {
  const tags=[];
  const add=(kind,label,reason,events,extra)=>tags.push({kind,label,reason,events,...extra});
  const rcWins=topFinishes.filter(e=>e.place===1 && majorKind(e)==="RC");
  if(rcWins.length)add("rc-winner","RC champion","You finished first at a Regional Championship main event.",rcWins);
  const wins=topFinishes.filter(e=>e.place===1 && majorKind(e)==="RQ");
  if(wins.length)add("rq-winner","RQ winner","You finished first at a Regional Qualifier main event.",wins);
  if(championships.length && !rcWins.length){
    add("rc-competitor","Regional Championship competitor","You played in a Regional Championship main event.",championships);
  }
  const known=solo.filter(e=>asText(e.deck?.name));
  const champions=groups(known,e=>cleanLegend(shortLegend(e.deck.name)).replace(/[‘’]/g,"'"),
    (_,events)=>shortLegend(events[0].deck.name));
  const lead=champions[0];
  if(lead && lead.length>=3 && lead.length/known.length>=.60 && known.length/solo.length>=.50){
    const printing=groups(lead.items,e=>cleanLegend(e.deck.name))[0].items;
    add("legend-main",lead.label+" main","You brought "+lead.label+" to "+lead.length+" of the "+known.length+
      " solo tournaments that listed your Legend. You had results from "+solo.length+" solo tournaments in total.",known,
      {legend:printing[0].deck.name,domains:printing.find(e=>e.deck.domains?.length===2)?.deck.domains});
  }else if(champions.length>=3 && known.length>=4){
    add("explorer","Legend explorer","You brought "+champions.length+" different champions to the "+known.length+" solo tournaments that listed your Legend.",known);
  }
  const topEights=topFinishes.filter(e=>e.place<=8);
  if(topEights.length>=2)add("top-eight","Professional","You made the Top 8 at "+topEights.length+" separate Regional Qualifiers or Championships.",topEights);
  else if(topEights[0]?.place===2)add("regional-finalist","Regional runner-up","You finished second at a Regional Qualifier or Regional Championship.",topEights);
  else if(topEights[0]?.place>2)add("regional-top-eight","Regional Top 8","You finished third through eighth at a Regional Qualifier or Regional Championship.",topEights);
  const locals=solo.filter(e=>/^(Nexus Night|Summoner Skirmish|Local Event)$/i.test((e.category||"").trim()));
  const localWins=locals.filter(e=>e.place===1 && (!e.field || e.field>1));
  if(localWins.length)add("local-champion","Local champion","You finished first at a local solo tournament.",localWins);
  const mirrorWins=mirrors.filter(m=>m.result==="W" && !m.event.registrationOnly);
  if(mirrorWins.length>=3)add("mirror-breaker","Mirror breaker","You won "+mirrorWins.length+" recorded matches in which both players used the same Legend.",[...new Set(mirrorWins.map(m=>m.event))]);
  const winRuns=solo.filter(e=>streak(e.matches,m=>m.result==="W").length>=5);
  if(winRuns.length)add("win-streak","Win streak","You won at least five consecutive rounds in one phase of a solo tournament.",winRuns);
  const cities=groups(solo,e=>{
    const city=asText(e.city);
    return city && !/^(?:online|remote|unknown|n\/a)$/i.test(city)?city.normalize("NFKC").toLowerCase():null;
  });
  if(cities.length>=3)add("on-tour","On tour","You recorded solo results in "+cities.length+" different cities.",cities.map(g=>g.items[0]));
  const qualifiers=majors.filter(e=>majorKind(e)==="RQ");
  if(qualifiers.length>=3)add("rq-regular","RQ regular","You played in "+qualifiers.length+" Regional Qualifier main events.",qualifiers);
  if(locals.length>=3)add("local","Local regular","You played in "+locals.length+" local tournaments, counting Nexus Nights, Summoner Skirmishes and events listed as local.",locals);
  if(qualifiers.length && qualifiers.length<3 && !championships.length && !wins.length){
    add("rq-competitor","RQ competitor","You played in a Regional Qualifier main event.",qualifiers);
  }
  return tags.slice(0,3);
}

function seasonHonors(p) {
  const solo=p.events.filter(e=>!isTeamEvent(e) && hasResult(e));
  const majorEvents=solo.filter(e=>majorKind(e));
  const championships=majorEvents.filter(e=>majorKind(e)==="RC");
  const finishes=majorEvents.filter(e=>positive(e.place) && (!e.field || e.place<=e.field))
    .sort((a,b)=>a.place-b.place || (b.field||0)-(a.field||0) || a.date.localeCompare(b.date));
  const bestRC=finishes.filter(e=>majorKind(e)==="RC").sort((a,b)=>a.place-b.place || a.date.localeCompare(b.date))[0] || null;
  const bestRQ=finishes.find(e=>majorKind(e)==="RQ") || null;
  const tops=finishes.filter(e=>e.place<=64);
  const organizer=sumPublished(solo.filter(e=>publishedRecord(e.published) && playedCount(e.published)>0));
  const fromRounds=p.played.length>0;
  const {W,L,D}=fromRounds?p.record:organizer;
  const sample=W+L+D;
  const scorecard={W,L,D,rate:sample?W/sample:null,sample,
    source:fromRounds?"Played rounds":sample?"Published standings":"No match results",
    events:fromRounds?p.roundCoverage:organizer.events};
  // Keep the four contributions in full precision until the final rounding.
  const winPoints=sample ? 34*Math.min(1,(W/sample)/.70)*Math.min(1,sample/16) : 0;
  const activityPoints=12*Math.min(1,solo.length/8);
  const streakPoints=Math.min(6,p.streak.length);
  const majorPoints=finishes.slice(0,3).reduce((sum,e,i)=>sum+48*[.52,.30,.18][i]*majorCredit(e.place),0);
  const score=Math.round(winPoints+activityPoints+streakPoints+majorPoints);
  const ranks=[["Challenger",85,2,8],["Grandmaster",77,2,32],["Master",68,1,64],
    ["Diamond",57,0,0],["Emerald",48,0,0],["Platinum",39,0,0],
    ["Gold",30,0,0],["Silver",18,0,0],["Bronze",0,0,0]];
  const rank=solo.length?ranks.find(([,minimum,n,place])=>score>=minimum && tops.filter(e=>e.place<=place).length>=n)[0]:"Unranked";
  const [title,titleReason]=seasonTitle(p,majorEvents,tops,championships);
  const rankReason=rank==="Unranked"?"Your rank unlocks with a solo tournament result.":
    "You earned "+rank+" with "+score+" of 100 Wrapped points. Your match results earned "+winPoints.toFixed(1)+"/34, solo tournament appearances "+activityPoints.toFixed(1)+
    "/12, longest winning streak "+streakPoints+"/6 and best three regional finishes "+majorPoints.toFixed(1)+
    "/48. The highest ranks also require finishes at separate Regional Qualifiers or Championships. Master needs one Top 64, Grandmaster two Top 32s, and Challenger two Top 8s.";
  return {title,titleReason,rank,score,rankReason,tags:seasonTags(solo,majorEvents,championships,tops,p.mirrors),bestMajor:finishes[0]||null,bestRC,bestRQ,majorEvents,championships,
    streak:p.streak,scorecard,rqTop64:tops.filter(e=>majorKind(e)==="RQ")};
}

function computeProfile(person) {
  const events = [...person.events].sort((a,b)=>a.date.localeCompare(b.date)||a.title.localeCompare(b.title,"en"));
  const solo=events.filter(event=>!isTeamEvent(event));
  const matches = solo.flatMap(event=>event.matches.map(match=>({...match,event})));
  const played = matches.filter(isPlayed);
  const scores = played.filter(match=>match.games && match.games.reduce((total,x)=>total+(x??0),0)>0);
  const record = count(matches);
  const days = [...new Set(events.map(event=>event.date))].sort();
  const dateBins = groups(events,event=>event.date.slice(0,7));
  const phaseKey = (match) => {
    const type = (match.type || "").toUpperCase();
    if (type.includes("ELIMINATION")) return "Top Cut";
    return type.includes("SWISS") ? "Swiss" : null;
  };
  const sets = groups(events,event=>event.set);
  const formats = groups(events,event=>event.format);
  const legends = groups(events,event=>event.deck ? cleanLegend(event.deck.name) : null,(_,items)=>items[0].deck.name);
  const legendMatches = groups(played,match=>match.ownDeck ? cleanLegend(match.ownDeck.name) : null,(_,items)=>items[0].ownDeck.name);
  const rivalLegends = groups(played,match=>match.rivalDeck ? cleanLegend(match.rivalDeck.name) : null,(_,items)=>items[0].rivalDeck.name);
  const domains = groups(events.flatMap(event=>event.deck?.domains??[]),domain=>domain.toLowerCase(),(_,items)=>items[0]);
  const rivals = groups(played,match=>match.rivalId,(_,items)=>lastOf(items).rival || "Opponent");
  const mirrors = played.filter(match=>!match.event.registrationOnly && sameDeck(match.ownDeck,match.rivalDeck));
  const byPhase = groups(played,phaseKey);
  const comparables = cohort(solo);
  const placements = solo.filter(event=>event.place).sort((a,b)=>a.place-b.place);
  const allTables = played.filter(match=>match.table);
  const recordedTables = [...allTables].sort((a,b)=>a.table-b.table);
  const scoreRows = groups(scores,match=>match.games[0]+"–"+match.games[1]+(match.games[2] ? "–"+match.games[2] : ""));
  const games = scores.reduce((s,match)=>({wins:s.wins+match.games[0],losses:s.losses+match.games[1],draws:s.draws+(match.games[2]??0),knownDraws:s.knownDraws+Number(match.games[2]!=null)}),{wins:0,losses:0,draws:0,knownDraws:0});
  const uniqueDates=days.map(day=>Date.parse(day)/86400000);
  const breaks=uniqueDates.slice(1).map((day,i)=>day-uniqueDates[i]);
  const starts = solo.flatMap(event=>event.matches.find(isPlayed) || []);
  const ends = solo.flatMap(event=>lastOf(event.matches.filter(isPlayed)) || []);
  const timeline = [...events].sort((a,b)=>a.date.localeCompare(b.date));
  const eventRuns=[...groupBy(matches,match=>match.event.key).values()].filter(rows=>rows.some(isPlayed));
  const longestInEvent=qualifier=>eventRuns.map(run=>streak(run,qualifier)).sort((a,b)=>b.length-a.length)[0]??[];
  const profile = {
    ...person,events,matches,played,record,scores,scoreRows,games,days,dateBins,
    published:sumPublished(events),roundCoverage:eventRuns.length,
    streak:longestInEvent(match=>match.result==="W"),lossStreak:longestInEvent(match=>match.result==="L"),
    unbeaten:longestInEvent(match=>match.result==="W" || match.result==="D"),
    starters:count(starts),closers:count(ends),hasStarts:starts.length,hasEnds:ends.length,
    withinAfterLoss:solo.flatMap(event=>recovery(event.matches.filter(isPlayed),"L")),
    bestRecovery:bestRecovery(solo),sets,formats,legends,legendMatches,rivalLegends,domains,rivals,mirrors,byPhase,placements,comparables,
    recordedTables,timeline,longestBreak:breaks.length?Math.max(...breaks):null,
    cities:groups(events,event=>event.city),countries:groups(events,event=>event.country),stores:groups(events,event=>event.store),
    categories:groups(events,event=>event.category),
    switches:timeline.filter((event,index)=>index>0 && event.date!==timeline[index-1].date && event.deck && timeline[index-1].deck && !sameDeck(event.deck,timeline[index-1].deck)).length,
    decklists:events.filter(event=>event.decklist),
    rated:events.filter(event=>event.rating!=null),
    ratedOpponents:played.filter(match=>match.rivalRating!=null).sort((a,b)=>b.rivalRating-a.rivalRating)
  };
  profile.honors=seasonHonors(profile);
  return profile;
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {checkTournament,projectTournament,computeProfile,rate,count,eventKey,eventDate,groups,sameDeck,playedCount,isPlayed,publishedRecord,sumPublished,majorKind,OUTCOMES};
}


"use strict";

let config, base, directory, lastSearch;
const embedded=new Map(), buckets=new Map(), nameParts=new Map();

async function readArchive(file,element) {
  let stream;
  if (file) {
    const response=await fetch(new URL(file,base),{signal:AbortSignal.timeout(20000)});
    if (!response.ok) throw Error("Archive download failed");
    stream=response.body;
  } else {
    if (!embedded.has(element)) {
      let resolve;
      const promise=new Promise(done=>{resolve=done;});
      embedded.set(element,{resolve,promise});
      postMessage({element});
    }
    const packed=await embedded.get(element).promise;
    if (!packed) throw Error("Archive block missing");
    const bytes=typeof Uint8Array.fromBase64==="function" ? Uint8Array.fromBase64(packed) :
      Uint8Array.from(atob(packed),c=>c.charCodeAt(0));
    stream=new Blob([bytes]).stream();
  }
  return new Response(stream.pipeThrough(new DecompressionStream("gzip"))).json();
}

function getDirectory() {
  if (!directory) directory=readArchive(config.search,"premier-directory")
    .then(data=>prepareDirectory(config.search?{people:data,events:config.events}:data))
    .catch(error=>{directory=null;throw error;});
  return directory;
}
async function search(filters,id) {
  if(config.parts){
    const slot=queryBucket(aliasForm(filters.q),config.sizes,i=>nameParts.has(config.parts[i]));
    if(slot!==null){
      const file=config.parts[slot];
      if(!file) return {rows:[],total:0};
      if(!nameParts.has(file)){
        if(nameParts.size>=8) nameParts.delete(nameParts.keys().next().value);
        nameParts.set(file,readArchive(file).then(people=>prepareDirectory({people,events:config.events}))
          .catch(error=>{nameParts.delete(file);throw error;}));
      }
      const part=await nameParts.get(file);
      if(id===lastSearch) return findPlayers(part,filters);
      return;
    }
  }
  const index=await getDirectory();
  if (id===lastSearch) return findPlayers(index,filters);
}

async function getSeason(key) {
  if (!/^\d{4}-[a-f0-9]{32}$/.test(key)) return null;
  if (config.seasons) {
    let target=key;
    for (let hop=0;hop<2;hop++) {
      const file=config.seasons[parseInt(target.slice(5,7),16)];
      if (!file) return null;
      if (!buckets.has(file)) {
        if (buckets.size>=3) buckets.delete(buckets.keys().next().value);
        buckets.set(file,readArchive(file).catch(error=>{buckets.delete(file);throw error;}));
      }
      const entry=(await buckets.get(file))[target];
      if (typeof entry==="string") { target=entry;continue; }
      return entry ? {...entry,key,indexedAt:config.refreshedAt,refreshedAt:entry.refreshedAt || config.refreshedAt} : null;
    }
    return null;
  }
  const index=await getDirectory();
  const person=index.people.find(p=>p.key===key || p.key===index.redirects[key]);
  if (!person) return null;
  const events=[],registrations=[];
  for (const [slot,id] of person.entries) {
    const t=await readArchive(null,"tournament-"+slot);
    const part=assembleSeason(person,[{t,id}],projectTournament);
    events.push(...part.events);
    registrations.push(...part.registrations);
  }
  return {...makeTournamentSeason({...person,key,refreshedAt:index.refreshedAt},events),registrations};
}

self.onmessage=async({data})=>{
  if (data.element) {
    embedded.get(data.element)?.resolve(data.packed);
    embedded.delete(data.element);
    return;
  }
  if (data.type==="init") { config=data.config;base=data.base;return; }
  try {
    let result;
    if (data.type==="season") {
      const season=await getSeason(data.value);
      result={data:season,profile:season?.events.length ? computeProfile(season) : null};
    }
    else if (data.type==="search") {
      lastSearch=data.id;
      result=await search(data.value,data.id);
    } else if (!config.parts) await getDirectory();
    postMessage({id:data.id,result});
  } catch (error) {
    postMessage({id:data.id,error:error.message});
  }
};
