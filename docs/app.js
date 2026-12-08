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
  const deck = readDeck(player.deck);
  if (deck && Array.isArray(overlay.domains)) deck.domains = overlay.domains.filter(asText);
  return {
    key,id:String(tournament.id),player:asText(player.name) || id,
    title:asText(overlay.title) || asText(tournament.name) || "Event " + tournament.id,
    date:eventDate(overlay.date) || eventDate(tournament.date),place:tournament.resultsFinal===false ? null : positive(player.finalStanding) ?? positive(finalStanding?.rank),field:registered,
    fieldSource:asText(overlay.fieldSource) || asText(tournament.fieldSource) || (registered ? "players in the standings" : null),
    set:asText(overlay.set)||asText(tournament.set),format:asText(overlay.format) || asText(tournament.format),category:asText(overlay.category) || asText(tournament.category),
    region:asText(tournament.region),city:asText(overlay.city),country:asText(overlay.country),store:asText(overlay.store),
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
const sameDeck = (a,b) => !!a && !!b && (a.id && b.id ? a.id === b.id : cleanLegend(a.name) === cleanLegend(b.name));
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
  if (isTeamEvent(event) || /pre[ -]*(?:regional|rq)|showdown|side[ -]*event|last[ -]chance|\bLCQ\b|\btrial\b/i.test(title+" "+(event.category || ""))) return null;
  const category = String(event.category || "").trim();
  if (category) return /^(regional qualifier|RQ)$/i.test(category) ? "RQ" :
    /^(regional championship|RC)$/i.test(category) ? "RC" : null;
  if (/\bregional qualifier\b/i.test(title)) return "RQ";
  if (/\bregional championship\b/i.test(title)) return "RC";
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
  if(topEight.length>=2) return ["The Crownseeker",topEight.length+" Top 8 finishes across distinct Regional Qualifiers and Championships."];
  if(championships.length) return ["The Rift Envoy","A result on the main stage of "+championships[0].title+"."];
  if(main && known>=3 && main.length>=known*.7) return ["The Oathbound",shortLegend(main.label)+" appeared at "+main.length+" of "+known+" tournaments with a known Legend."];
  if(p.legends.length>=4 && p.switches>=2) return ["The Shifting Blade",p.legends.length+" different Legends and "+p.switches+" changes between adjacent, differently dated tournaments with known Legends."];
  const jointLeaders=main ? p.legends.filter(g=>g.length===main.length).length : 0;
  if(known>=6 && jointLeaders>=3) return ["The Many-Faced Sentinel",jointLeaders+" Legends shared the lead with "+main.length+" appearances apiece across "+known+" known event Legends."];
  if(p.streak.length>=5) return ["The Unbroken Spear",p.streak.length+" straight match wins at "+p.streak[0].event.title+"."];
  if(topFinishes.length) return ["The Crestbearer","A Top 64 finish at "+topFinishes[0].title+"."];
  if(majors.length>=3) return ["The Horizon Walker",majors.length+" appearances in Regional Qualifiers and Championships."];
  if(p.stores[0]?.length>=3 && p.stores[0].length>=p.events.length*.6) return ["The Hall Warden",p.stores[0].length+" of "+p.events.length+" tournaments at "+p.stores[0].label+"."];
  const localWin=local.find(e=>e.place===1 && !isTeamEvent(e));
  if(localWin) return ["The Ember Crown","A first-place finish at "+localWin.title+"."];
  if(p.stores.length>=3) return ["The Wandering Blade",p.stores.length+" different tournament venues in the season record."];
  if(p.streak.length>=3) return ["The Emberblade",p.streak.length+" consecutive match wins at "+p.streak[0].event.title+"."];
  if(p.events.length>=3) return ["The Wayfarer",p.events.length+" tournament appearances in the selected season."];
  return ["The First Spark",p.events.length+" recorded tournament "+(p.events.length===1?"appearance.":"appearances.")];
}

function seasonTags(solo, majors, championships, topFinishes) {
  const tags=[];
  const add=(label,reason,events)=>tags.push({label,reason,events});
  if(championships.length){
    add("Regional Championship competitor","A result confirms participation in a main-event Regional Championship.",championships);
  }
  const known=solo.filter(e=>asText(e.deck?.name));
  const champions=groups(known,e=>cleanLegend(shortLegend(e.deck.name)).replace(/[‘’]/g,"'"),
    (_,events)=>shortLegend(events[0].deck.name));
  const lead=champions[0];
  if(lead && lead.length>=3 && lead.length/known.length>=.60 && known.length/solo.length>=.50){
    add(lead.label+" main",lead.label+" appeared at "+lead.length+" of "+known.length+
      " solo tournaments with a known Legend. Legend coverage: "+known.length+" of "+solo.length+" solo results.",known);
  }else if(champions.length>=3 && known.length>=4){
    add("Legend explorer",champions.length+" different champions appeared across "+known.length+" known solo event Legends.",known);
  }
  const topEights=topFinishes.filter(e=>e.place<=8);
  if(topEights.length>=2)add("Repeat major Top 8",topEights.length+" Top 8 finishes in separate RQs or RCs.",topEights);
  const qualifiers=majors.filter(e=>majorKind(e)==="RQ");
  if(qualifiers.length>=3)add("RQ regular","Recorded results at "+qualifiers.length+" main-event Regional Qualifiers.",qualifiers);
  const locals=solo.filter(e=>/^(Nexus Night|Summoner Skirmish|Local Event)$/i.test((e.category||"").trim()));
  if(locals.length>=3)add("Local regular","Recorded results at "+locals.length+" Nexus Nights, Summoner Skirmishes or other events classified as Local Event.",locals);
  if(qualifiers.length && qualifiers.length<3 && !championships.length){
    add("RQ competitor","A result confirms participation in a main-event Regional Qualifier.",qualifiers);
  }
  return tags.slice(0,3);
}

function seasonHonors(p) {
  const solo=p.events.filter(e=>!isTeamEvent(e) && hasResult(e));
  const majorEvents=solo.filter(e=>majorKind(e));
  const championships=majorEvents.filter(e=>majorKind(e)==="RC");
  const finishes=majorEvents.filter(e=>positive(e.place) && (!e.field || e.place<=e.field))
    .sort((a,b)=>a.place-b.place || (b.field||0)-(a.field||0) || a.date.localeCompare(b.date));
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
  const rankReason=rank==="Unranked"?"A solo tournament result is needed for a Wrapped rank.":
    score+"/100 Wrapped points. Match results "+winPoints.toFixed(1)+"/34, solo appearances "+activityPoints.toFixed(1)+
    "/12, win streak "+streakPoints+"/6, best three RC/RQ finishes "+majorPoints.toFixed(1)+
    "/48. Master requires one Top 64, Grandmaster two Top 32s and Challenger two Top 8s at distinct RCs or RQs.";
  return {title,titleReason,rank,score,rankReason,tags:seasonTags(solo,majorEvents,championships,tops),bestMajor:finishes[0]||null,majorEvents,championships,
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
  const mirrors = played.filter(match=>sameDeck(match.ownDeck,match.rivalDeck));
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

const cardLibrary = JSON.parse(document.getElementById("visual-assets").textContent);
const calendarMonth = new Intl.DateTimeFormat("en", {month:"short", timeZone:"UTC"});

function monthlyCounts(p) {
  const values = Array(12).fill(0);
  for (const e of p.events) values[Number(e.date.slice(5,7))-1]++;
  return values;
}

function seasonCalendar(p) {
  const bins = monthlyCounts(p), max = Math.max(...bins,1);
  return '<figure class="calendar-plot"><figcaption>Events by month</figcaption><div class="months">'+bins.map((n,i)=>{
    const label = calendarMonth.format(Date.UTC(2020,i,1));
    return '<div class="month"><span>'+n+'</span><div class="month-track"><i style="height:'+Math.round(100*n/max)+'%"></i></div><b>'+label+'</b></div>';
  }).join("")+'</div></figure>';
}

function resultStrip(items) {
  const counts=count(items), n=items.filter(isPlayed).length;
  if (!n) return "";
  return '<figure class="result-strip"><figcaption>Verified match results</figcaption><div class="segments" aria-hidden="true">'+
    ["W","L","D"].filter(key=>counts[key]).map(key=>'<i data-result="'+key+'" style="flex:'+counts[key]+'"></i>').join("")+
    '</div><div class="key">'+["W","L","D"].map(key=>'<span><i data-result="'+key+'"></i>'+counts[key]+' '+({W:"wins",L:"losses",D:"draws"})[key]+'</span>').join("")+'</div></figure>';
}

function swissPositions(event,phase) {
  const rows=event.standings.filter(s=>s.phase===phase&&s.type?.toUpperCase().includes("SWISS")&&positive(s.rank));
  if(rows.length<2)return "";
  const max=Math.max(...rows.map(s=>s.rank));
  return '<figure class="rank-chart"><figcaption>Swiss standings after each published round · '+esc(event.title)+'</figcaption><div class="rank-window">'+rows.map(s=>
    '<div><b>#'+fmt(s.rank)+'</b><i style="height:'+Math.round(12+72*(1-(s.rank-1)/Math.max(1,max-1)))+'px"></i><span>R'+fmt(s.round)+'</span></div>'
  ).join("")+'</div></figure>';
}

function matchupChart(p) {
  if(!p.rivalLegends.length)return "";
  return '<figure class="matchup-figure"><figcaption>Results against your most frequent opposing Legends</figcaption>'+
    p.rivalLegends.slice(0,5).map(g=>{
      const rec=count(g.items);
      return '<div class="matchup-row"><b>'+esc(shortLegend(g.label))+'</b><div class="segments" aria-hidden="true">'+
        ["W","L","D"].filter(k=>rec[k]).map(k=>'<i data-result="'+k+'" style="flex:'+rec[k]+'"></i>').join("")+'</div><span>'+esc(record(rec))+'</span></div>';
    }).join("")+'<small>Wins / losses / draws, from known opposing decks.</small></figure>';
}

function seasonExtras(p,add) {
  const deciding=p.scores.filter(m=>!(m.games[2]>0)&&((m.games[0]===2&&m.games[1]===1&&m.result==="W")||(m.games[0]===1&&m.games[1]===2&&m.result==="L")));
  if(deciding.length) add("distance","Close scorelines","When it finished 2–1",count(deciding).W+" / "+deciding.length,"2–1 scorelines won",
    "Matches with a recorded 2–1 or 1–2 score.",[[deciding.length,"deciding matches"],[p.scores.length,"matches with a known score"]],
    resultStrip(deciding),"green");

  const ranked=p.events.filter(e=>positive(e.field)&&positive(e.place)&&e.place<=e.field);
  if(ranked.length){
    const crowd=[...ranked].sort((a,b)=>b.field-a.field||a.place-b.place)[0];
    add("field-size","Biggest stage","The biggest field you entered",fmt(crowd.field),"players in the published field",crowd.title+".",
      [["#"+fmt(crowd.place),"your finish"],[pct(crowd.place/crowd.field),"top share of the field"]],
      table(["Event","Field","Finish"],[...ranked].sort((a,b)=>b.field-a.field).slice(0,5).map(e=>[e.title,e.field,"#"+fmt(e.place)])),"blue");
  }

  const climbs=[];
  for(const event of p.events){
    let previous;
    for(const s of event.standings||[]){
      if(previous && s.type?.toUpperCase().includes("SWISS") && s.phase===previous.phase && s.type===previous.type &&
          s.round===previous.round+1 && positive(s.rank)&&positive(previous.rank)&&previous.rank>s.rank){
        climbs.push({event,from:previous,to:s,delta:previous.rank-s.rank});
      }
      previous=s;
    }
  }
  if(climbs.length){
    climbs.sort((a,b)=>b.delta-a.delta);
    const c=climbs[0];
    add("climb","Swiss climb","Your biggest Swiss climb","+"+fmt(c.delta),"places gained in one round",c.event.title+".",
      [["#"+fmt(c.from.rank),"after round "+c.from.round],["#"+fmt(c.to.rank),"after round "+c.to.round]],
      swissPositions(c.event,c.to.phase)+table(["Event","Round","From","To"],climbs.slice(0,5).map(x=>[x.event.title,x.to.round,"#"+fmt(x.from.rank),"#"+fmt(x.to.rank)])),"pink");
  }

  const quarters=groups(p.events,e=>Math.ceil(Number(e.date.slice(5,7))/3)).sort((a,b)=>a.value-b.value);
  if(quarters.length>1){
    const active=[...quarters].sort((a,b)=>b.length-a.length||a.value-b.value)[0];
    add("quarters","Quarter splits","Your season in four splits",active.length,"events in Q"+active.value,
      "Tournament volume and published records by calendar quarter.",[],
      table(["Quarter","Events","W-L-D","Results published"],quarters.map(q=>{const s=sumPublished(q.items);return ["Q"+q.value,q.length,s.events?record(s):null,s.events+" / "+q.length];})),"lilac");
  }
  const decks=p.events.filter(e=>e.deck);
  add("coverage","Coverage","What the archive can see",p.roundCoverage+" / "+p.events.length,"events with played-round detail",
    "The source coverage behind this season.",[[decks.length,"events with a named Legend"],[p.published.events,"published records"]],
    note("An event with only standings still contributes to the season record. Missing Legends, scores and tables are left unknown."),"blue");
}

function backgroundForProfile(p) {
  const name=p.legends[0]?.label || "";
  const editions=cardLibrary.backdrops[name.toLowerCase().replace(/[^a-z0-9]/g,"")];
  if(!editions)return null;
  return p.honors.championships.length && editions.alternate ? editions.alternate : editions.standard;
}

function artFor(legend) {
  return legend && cardLibrary.cards.find(a=>cleanLegend(a.name)===cleanLegend(legend));
}
function artForProfile(p) {
  return p.legends.map(g=>({g,asset:artFor(g.label)})).find(x=>x.asset);
}
function artworkButton(asset,label) {
  return '<button class="art-thumb" type="button" data-art="'+esc(asset.code)+'" aria-label="'+esc("View "+asset.name)+'"><img src="'+esc(asset.src)+'" alt="'+esc(asset.name)+'" decoding="async"></button>'+
    (label?'<span class="art-caption">'+esc(label)+'</span>':"");
}
function artShelf(p){
  const known=p.legends.filter(g=>artFor(g.label));
  return known.length?'<div class="art-shelf">'+known.map(g=>'<figure>'+artworkButton(artFor(g.label),null)+'<figcaption>'+esc(shortLegend(g.label))+' · '+g.length+' '+(g.length===1?"event":"events")+'</figcaption></figure>').join("")+'</div>':"";
}
function showArtwork(code) {
  const item=cardLibrary.cards.find(a=>a.code===code);
  if(!item)return;
  $("art-title").textContent=item.name;
  $("art-body").innerHTML='<img class="full-card" src="'+esc(item.src)+'" alt="'+esc(item.name+' — full English printing')+'"><p>'+esc(item.code)+' · '+link("Card source",item.source)+'</p>';
  $("art-dialog").showModal();
}
function cover(p){
  const featured=artForProfile(p), best=p.placements[0], wins=p.placements.filter(e=>e.place===1).length;
  const label=p.sample?"Tournament season · December 2 snapshot":"Tournament season · indexed results";
  $("edition").textContent=p.year+" / "+label;
  $("cover-story").textContent=wins?"You won "+wins+" "+(wins===1?"event":"events")+" across "+p.events.length+" recorded appearances.":
    best?"Your best recorded finish was #"+fmt(best.place)+" at "+best.title+".":p.events.length+" tournament appearances on record.";
  const coverVisual=$("cover-visual");
  coverVisual.dataset.mode=featured?"card":"record";
  const months=monthlyCounts(p),peak=Math.max(1,...months);
  const strip=months.map(n=>'<i style="height:'+Math.max(3,Math.round(32*n/peak))+'px"></i>').join("");
  coverVisual.innerHTML='<div class="cover-press" aria-hidden="true"></div>'+
    (featured?'<figure class="hero-print">'+artworkButton(featured.asset,null)+'</figure><div class="cover-caption"><b>'+esc(shortLegend(featured.g.label))+'</b><span>From your recorded Legends</span></div>':
    '<div class="season-ticket"><span>SEASON RECORD</span><strong>'+esc(p.year)+'</strong><div class="ticket-bars" aria-hidden="true">'+strip+'</div><small>'+p.events.length+' events on file</small></div>');
  const monthGroup=p.dateBins[0], leader=p.legends[0];
  const tiles=[
    best&&["finish","Best finish","#"+fmt(best.place),best.title],
    leader?["legend","Recorded Legend",shortLegend(leader.label),leader.length+" of "+p.events.filter(e=>e.deck).length+" known event decks"]:
      ["record","Published scorecard",record(p.published.events?p.published:p.record),p.published.events?"Wins · losses · draws":"Verified rounds"],
    monthGroup&&["calendar",p.dateBins.filter(g=>g.length===monthGroup.length).length>1?"Joint busiest month":"Busiest month",month(monthGroup.label),monthGroup.length+" recorded "+(monthGroup.length===1?"event":"events")]
  ].filter(x=>x&&cards.some(c=>c.id===x[0]));
  $("highlights").innerHTML=tiles.map(([id,label,value,caption])=>'<button type="button" data-go="'+id+'"><span>'+esc(label)+'</span><strong>'+esc(value)+'</strong><small>'+esc(caption)+'</small></button>').join("");
}

"use strict";

// Used by both the HTTP service and the downloadable yearbook.
function aliasForm(value) {
  const input=String(value??"").trim();
  const ascii=/^[\x00-\x7f]*$/.test(input);
  const raw=ascii?input:input.normalize("NFKC");
  const full=raw.toLowerCase();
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

const finderNormalize=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const hasArchive=!!document.querySelector('meta[name="archive-service"]');
const archiveCachePrefix="riftbound-wrapped:season:v2:";
const pageSize=30;
const archiveConfig=JSON.parse(document.getElementById("archive-config").textContent);
let searchRequest, searchDelay, catalogPromise, searchPage;
let searchGeneration=0, tournamentOptions=[];
let archiveWorker, workerUrl, nextRequest=0;
const pendingRequests=new Map();
const firstPages=new Map();
let latestLookup;

function firstPagesFor(group) {
  if (!firstPages.has(group)) {
    const ready=fetch(archiveConfig.quick[group]).then(response=>{
      if (!response.ok) throw Error("Tournament list unavailable");
      return new Response(response.body.pipeThrough(new DecompressionStream("gzip"))).json();
    }).catch(()=>{firstPages.delete(group);return null;});
    firstPages.set(group,ready);
  }
  return firstPages.get(group);
}
async function staticLookup(filters) {
  const {q,year,event,offset}=filters;
  if (archiveConfig.quick && !year && !offset) {
    const initial=q.trim().toLowerCase();
    const group=!initial && event ? "rosters" : !event && /^[a-z0-9]$/.test(initial) ? "initials" : null;
    if (group) {
      const rows=(await firstPagesFor(group))?.[initial || event];
      if (rows) return rows;
      if (latestLookup?.key!==JSON.stringify(filters)) return;
    }
  }
  return askArchive("search",filters);
}
function lookupPlayers(filters) {
  const key=JSON.stringify(filters);
  if (latestLookup?.key!==key) {
    const result=staticLookup(filters).catch(error=>{
      if (latestLookup?.key===key) latestLookup=null;
      throw error;
    });
    latestLookup={key,result};
  }
  return latestLookup.result;
}

function askArchive(type,value) {
  return new Promise((resolve,reject)=>{
    if (!archiveWorker) {
      workerUrl=archiveConfig.worker || URL.createObjectURL(new Blob(
        [document.getElementById("archive-worker").textContent],{type:"text/javascript"}));
      archiveWorker=new Worker(workerUrl);
      archiveWorker.onmessage=({data})=>{
        if (data.element) {
          archiveWorker.postMessage({element:data.element,packed:document.getElementById(data.element)?.textContent});
          return;
        }
        const pending=pendingRequests.get(data.id);
        if (!pending) return;
        pendingRequests.delete(data.id);
        if (data.error) pending.reject(new Error(data.error));
        else pending.resolve(data.result);
      };
      archiveWorker.onerror=()=>{
        for (const request of pendingRequests.values()) request.reject(new Error("Tournament archive unavailable"));
        pendingRequests.clear();
        archiveWorker.terminate();
        archiveWorker=null;
        if (!archiveConfig.worker) URL.revokeObjectURL(workerUrl);
      };
      archiveWorker.postMessage({type:"init",config:archiveConfig,base:document.baseURI});
    }
    const id=++nextRequest;
    pendingRequests.set(id,{resolve,reject});
    archiveWorker.postMessage({id,type,value});
  });
}
let preparedKey, preparedSeason;
function prepareSeason(key) {
  if (key!==preparedKey || !preparedSeason) {
    preparedKey=key;
    preparedSeason=askArchive("season",key).catch(error=>{
      if (preparedKey===key) preparedSeason=null;
      throw error;
    });
  }
  return preparedSeason;
}
function loadTournamentOptions(){
  if(!catalogPromise){
    const request=hasArchive?fetch("/api/tournaments").then(r=>{if(!r.ok)throw Error();return r.json();}):
      Promise.resolve(archiveConfig.events);
    catalogPromise=request.then(events=>{tournamentOptions=events;return events;})
      .catch(error=>{catalogPromise=null;throw error;});
  }
  return catalogPromise;
}
function searchRow(key,title,detail,remote=false){
  return '<button type="button" class="search-result" '+(remote?'data-archive':'data-profile')+'="'+esc(key)+'"><b>'+esc(title)+'</b><small>'+esc(detail)+'</small></button>';
}
function searchYears(){
  const select=$("lookup-year"), previous=select.value;
  const indexed=(document.querySelector('meta[name="archive-years"]')?.content||"").split(",");
  const years=[...new Set([...profiles.map(p=>String(p.year)),...indexed,...tournamentOptions.map(t=>t.date.slice(0,4))].filter(Boolean))].sort().reverse();
  select.replaceChildren(new Option("All seasons",""),...years.map(y=>new Option(y,y)));
  if(years.includes(previous)) select.value=previous;
}
function setTournamentOptions(){
  const select=$("lookup-event");
  if(!select)return;
  const previous=select.value, year=$("lookup-year").value;
  const events=tournamentOptions.filter(t=>!year||t.date.startsWith(year+"-")).sort((a,b)=>a.name.localeCompare(b.name,"en")||b.date.localeCompare(a.date));
  select.replaceChildren(new Option("All tournaments",""),...events.map(t=>new Option(t.name+" · "+t.date,t.key)));
  if(events.some(t=>t.key===previous))select.value=previous;
}
function localOptions(query){
  const year=$("lookup-year")?.value;
  const needle=aliasForm(query);
  const local=profiles.filter(p=>!p.sample && !p.archive && !($("lookup-event")?.value) && (!year||String(p.year)===year))
    .map(p=>({p,rank:needle.full?Math.min(aliasScore(needle,aliasForm(p.name)),aliasScore(needle,aliasForm(p.riotId))):0}))
    .filter(x=>Number.isFinite(x.rank)).sort((a,b)=>a.rank-b.rank).map(x=>x.p);
  return local.map(p=>{
    const latest=[...p.events].sort((a,b)=>b.date.localeCompare(a.date))[0];
    return searchRow(p.key,p.riotId||p.name,["Imported story",p.year,latest?.title,latest?.date].filter(Boolean).join(" · "));
  });
}
function renderLocalOptions(query){
  $("lookup-results").innerHTML=localOptions(query).join("");
  $("lookup-status").textContent="Search by name, or pick a tournament to see who entered.";
}
function cancelLookup(){
  clearTimeout(searchDelay);
  searchGeneration++;
  searchRequest?.abort();
}
function cachedMatches(query,year,event){
  const needle=aliasForm(query);
  const matches=[];
  try{
    for(let i=0;i<localStorage.length;i++){
      const key=localStorage.key(i);
      if(!key?.startsWith(archiveCachePrefix))continue;
      let p;
      try{p=JSON.parse(localStorage.getItem(key));}catch{continue;}
      if(!p?.archive || !p.events?.length || !p.refreshedAt || year&&p.year!==year ||
         event&&!p.events.some(e=>e.key===event) || needle.full&&!Number.isFinite(aliasScore(needle,aliasForm(p.name))))continue;
      matches.push(searchRow(p.key,p.name,[p.year,p.events[0].title,"Last saved "+p.refreshedAt.slice(0,10)].join(" · "),true));
    }
  }catch{}
  return matches;
}
async function searchArchive(more=false){
  const append=more===true&&searchPage;
  cancelLookup();
  const generation=searchGeneration, q=$("lookup").value.trim();
  const year=$("lookup-year")?.value||"", event=$("lookup-event")?.value||"";
  if(!q&&!event){renderLocalOptions(q);searchPage=null;return;}
  const local=append?[]:localOptions(q);
  if(!append)searchPage={offset:0,local:local.length};
  const list=$("lookup-results");
  const pager=list.querySelector("[data-more]");
  if(pager)pager.disabled=true;
  searchRequest=new AbortController();
  if(!list.childElementCount)$("lookup-status").textContent="Finding players\u2026";
  try{
    let result;
    const filters={q,year,event,offset:searchPage.offset};
    if(hasArchive){
      const params=new URLSearchParams(filters);
      const response=await fetch("/api/players?"+params,{signal:searchRequest.signal});
      if(!response.ok)throw Error();
      const rows=await response.json();
      result={rows,total:Number(response.headers.get("X-Total-Count")??rows.length)};
    }else{
      result=await lookupPlayers(filters);
    }
    if(generation!==searchGeneration)return;
    const rows=result.rows.map(r=>searchRow(r.key,r.name,
      [r.year,r.entryOnly?"On the entry list":r.count+" "+(r.count===1?"tournament":"tournaments"),r.enteredAs?"Entered as "+r.enteredAs:null,r.event,r.date,r.place?"#"+r.place:null,r.legend].filter(Boolean).join(" \u00b7 "),true));
    if (!hasArchive && result.total===1 && result.rows.length) prepareSeason(result.rows[0].key).catch(()=>{});
    searchPage.offset+=result.rows.length;
    const remaining=result.total-searchPage.offset;
    if(remaining>0)rows.push('<button type="button" class="button subtle" data-more>Show '+Math.min(remaining,pageSize)+' more players</button>');
    if(append){pager?.remove();list.insertAdjacentHTML("beforeend",rows.join(""));}
    else list.innerHTML=local.join("")+rows.join("");
    $("lookup-status").textContent=result.total?
      (event?"Tournament entry list":"Tournament matches")+" · "+searchPage.offset+" of "+result.total+". Choose a player.":searchPage.local?"Imported seasons matching this name.":
      "No tournament alias found. Try a shorter name or choose their tournament.";
  }catch(error){
    if(error.name==="AbortError"||generation!==searchGeneration)return;
    if(pager)pager.disabled=false;
    const saved=append?[]:cachedMatches(q,year,event);
    if(!append)list.innerHTML=local.join("")+saved.join("");
    $("lookup-status").textContent=saved.length?"The tournament list is unavailable. You can reopen a saved season below.":
      "The tournament list could not be opened. Try again.";
  }
}
async function openArchive(key){
  cancelLookup();
  const generation=searchGeneration;
  $("lookup-status").textContent="Opening your season…";
  let data, prepared;
  try{
    if(hasArchive){
      const res=await fetch("/api/season?key="+encodeURIComponent(key));
      if(generation!==searchGeneration)return;
      if(res.status===404){$("lookup-status").textContent="We couldn’t find this season. Search for the player again.";return;}
      if(!res.ok)throw Error();
      data=await res.json();
    }else ({data,profile:prepared}=await prepareSeason(key));
    if(data?.key!==key || !data.refreshedAt || (!data.events?.length && !data.registrations?.length))throw Error();
    try {if(hasArchive)localStorage.setItem(archiveCachePrefix+key,JSON.stringify(data));} catch {}
  }catch{
    try{
      data=JSON.parse(localStorage.getItem(archiveCachePrefix+key));
      if(data?.key!==key || (!data.events?.length&&!data.registrations?.length) || !data.refreshedAt)throw Error();
      data.stale=true;
    }catch{data=null;}
  }
  if(generation!==searchGeneration)return;
  if(!data){$("lookup-status").textContent="This season could not be opened. Try another name.";return;}
  if(!data.events.length){
    $("lookup-status").textContent=data.name+" is on the entry list. No tournament results have been published for this player.";
    $("lookup-results").innerHTML='<ul class="source-list">'+data.registrations.map(r=>'<li>'+link(r.title,r.url)+' · '+esc(r.date)+'</li>').join("")+'</ul>';
    return;
  }
  profiles=[...profiles.filter(p=>!p.archive),data];
  if($("search-dialog").open)$("search-dialog").close();
  switchProfile(data.key,undefined,true,prepared);
  $("announce").textContent=data.stale?"Showing the season saved on "+data.refreshedAt.slice(0,10)+".":"Season opened for "+data.name+".";
}
function installFinder(){
  const dialog=$("search-dialog");
  if (!hasArchive && !location.search) {
    if (archiveConfig.quick) firstPagesFor("initials");
    const warm=()=>askArchive("warm").catch(()=>{});
    if (archiveConfig.worker) warm();
    else if (window.requestIdleCallback) requestIdleCallback(warm,{timeout:800});
    else setTimeout(warm,100);
  }
  if (archiveConfig.parts) {
    $("entry").addEventListener("input",event=>{
      const q=event.target.value.trim();
      if (q.length>=2) lookupPlayers({q,year:"",event:"",offset:0}).catch(()=>{});
    });
  }
  function openFinder(query="",byTournament=false){
    if (byTournament && archiveConfig.quick) firstPagesFor("rosters");
    cancelLookup();
    $("lookup-year").value="";
    $("lookup-event").value="";
    loadTournamentOptions().then(()=>{
      if(dialog.open){searchYears();setTournamentOptions();}
    }).catch(()=>{});
    $("lookup-results").replaceChildren();
    $("lookup").value=query;
    const target=$(byTournament?"lookup-event":"lookup");
    if(!dialog.open){
      $("lookup").autofocus=!byTournament;
      $("lookup-event").autofocus=byTournament;
      dialog.showModal();
    } else target.focus();
    searchArchive();
  }
  document.addEventListener("click",event=>{
    if(event.target.closest("#browse-rosters"))openFinder("",true);
    else if(event.target.closest("#find-player,[data-find-player]"))openFinder();
  });
  document.addEventListener("submit",event=>{
    if(event.target.matches("[data-season-search]")){
      event.preventDefault();
      openFinder(String(new FormData(event.target).get("q")||""));
    }
  });
  $("lookup").addEventListener("input",()=>{
    cancelLookup();
    if (hasArchive) searchDelay=setTimeout(searchArchive,75);
    else searchArchive();
  });
  $("lookup-year")?.addEventListener("change",()=>{setTournamentOptions();searchArchive();});
  $("lookup-event")?.addEventListener("change",()=>searchArchive());
  $("lookup-form").addEventListener("submit",event=>{
    event.preventDefault();
    cancelLookup();
    searchArchive();
  });
  dialog.addEventListener("close",()=>{if(!dialog.open) cancelLookup();});
  if (archiveConfig.seasons) {
    const prefetch=event=>{
      const row=event.target.closest("[data-archive]");
      if (row && !row.contains(event.relatedTarget)) prepareSeason(row.dataset.archive).catch(()=>{});
    };
    for(const type of ["pointerover","focusin","pointerdown"]) $("lookup-results").addEventListener(type,prefetch);
  }
  $("lookup-results").addEventListener("click",event=>{
    const button=event.target.closest("button");if(!button)return;
    if(button.hasAttribute("data-more")){searchArchive(true);return;}
    if(button.dataset.archive){openArchive(button.dataset.archive);return;}
    switchProfile(button.dataset.profile);dialog.close();
  });
  document.addEventListener("click",event=>{
    const art=event.target.closest("[data-art]");
    if(art){showArtwork(art.dataset.art);return;}
    const jump=event.target.closest("[data-go]");
    if(jump){const i=cards.findIndex(c=>c.id===jump.dataset.go);setView(false);showChapter(i);}
  });
  $("credits").addEventListener("click",()=>{
    $("art-title").textContent="Art credits";
    $("art-body").innerHTML=note("Card illustrations and Riftbound artwork belong to Riot Games. Season illustrations use the art from the named Riftbound Legend printing. All season backgrounds are cropped from the published cards in Riot’s gallery. English card printings come from the kshafiei/riftbound-images collection.")+
      '<p>'+link("Riftbound portal artwork","https://playriftbound.com/en-us/")+' · '+link("League of Legends ranked emblems","https://static.developer.riotgames.com/docs/lol/ranked-emblems-latest.zip")+' · '+link("Cinzel","https://fonts.google.com/specimen/Cinzel")+' · '+link("Barlow","https://fonts.google.com/specimen/Barlow")+'</p>'+
      '<details><summary>Riftbound Legend artwork</summary><ul class="source-list">'+Object.values(cardLibrary.backdrops).flatMap(a=>
        [a.standard,a.alternate].filter(Boolean).map(p=>'<li>'+link(a.name+" · "+p.variant+" · "+p.printing,p.source)+' · '+esc(p.artist)+'</li>')).join("")+'</ul></details>'+
      '<h3>Card printings</h3><ul class="source-list">'+[...cardLibrary.cards,...cardLibrary.overnumbers].map(a=>'<li>'+link(a.name+" · "+a.code,a.source)+'</li>').join("")+'</ul>';
    $("art-dialog").showModal();
  });
}


"use strict";

const editorialStyle = document.createElement("style");
editorialStyle.textContent = `
.story-bars{display:grid;grid-template-columns:repeat(12,minmax(0,1fr));gap:3px;align-items:end}
.story-bar{display:grid;grid-template-rows:1em 45px 1em;text-align:center;align-items:end;font:600 .74rem/1 system-ui}
.story-bar i{display:block;width:76%;min-height:1px;margin:0 auto;background:currentColor;opacity:.46}
.story-bar[data-peak] i{opacity:1}.story-bar small{font-size:.68rem}
.story-run,.story-splits{display:flex;gap:.45rem;flex-wrap:wrap;align-items:center}
.story-run span,.story-splits span{border:1px solid currentColor;border-radius:.3rem;padding:.27em .39em;font:600 .87rem/1.2 system-ui}
.story-run span{display:grid;min-width:2.1rem;text-align:center}.story-run small{font:.69rem/1.3 system-ui}
.story-leaders,.story-timeline{display:grid;gap:.3rem;list-style:none;padding:0;margin:.35rem 0;text-align:left;font:600 .88rem/1.2 Barlow,system-ui}
.story-leaders li,.story-timeline li{display:flex;align-items:baseline;gap:.6rem;min-width:0}
.story-leaders .place,.story-timeline time{color:var(--gold,#ffbc65);font-variant-numeric:tabular-nums}
.story-leaders .place{min-width:1.75em}.story-leaders b,.story-timeline b{overflow-wrap:anywhere}
.story-leaders li>small{margin-left:auto;white-space:nowrap;font:inherit}.story-timeline time{min-width:7.8em}
.story-position{height:.5rem;border-radius:1rem;background:#f2edd54a;position:relative;margin:.8rem 0}
.story-position i{position:absolute;height:1.25rem;width:.35rem;border-radius:.3rem;top:-.37rem;background:var(--gold,#ffbc65)}
.story-source-rows{padding-left:1.25rem}.story-source-rows li{margin:.65rem 0}.story-source-rows small{display:block}.story-source-rows a{text-underline-offset:.16em}
`;
document.head.appendChild(editorialStyle);

const editorialMonth = new Intl.DateTimeFormat("en-US",{month:"long",timeZone:"UTC"});

function editorialEventRows(events, detail = () => "") {
  return '<ul class="story-source-rows">'+events.map(e=>{
    const qualifier=[e.date,e.source || "Tournament file",e.format].filter(Boolean).join(" · ");
    return "<li>"+link(e.title,e.url)+"<small>"+esc(qualifier)+"</small>"+esc(detail(e))+
      (e.premierUrl && e.premierUrl!==e.roundUrl?" · "+link("Tournament results",e.premierUrl):"")+
      (e.roundUrl?" · "+link("Round log",e.roundUrl):e.roundSource?" · "+esc(e.roundSource):"")+"</li>";
  }).join("")+"</ul>";
}
function editorialRoundRows(matches) {
  const events=groupBy(matches,m=>m.event);
  return editorialEventRows([...events.keys()],e=>events.get(e).map(m=>
    [m.phase,roundName(m),m.result,m.rival && "vs "+m.rival,m.rivalDeck?.name,m.games && matchScore(m)].filter(Boolean).join(" ")
  ).join(" · "));
}
function editorialSplits(rows) {
  return '<div class="story-splits">'+rows.map(s=>"<span>"+esc(s)+"</span>").join("")+"</div>";
}
function editorialRun(rows) {
  const shown=rows.slice(0,8);
  return '<div class="story-run">'+shown.map((m,i)=>'<span style="--win:'+i+'" title="'+esc(roundName(m))+'">'+esc(m.result)+"<small>R"+fmt(m.round)+"</small></span>").join("")+
    (rows.length>shown.length?"<span>+"+(rows.length-shown.length)+"</span>":"")+"</div>";
}
function meetingStrip(matches) {
  const shown=matches.slice(-5);
  const label=shown.length<matches.length?"Last 5 recorded meetings":"Recorded "+(shown.length===1?"meeting":"meetings");
  return '<div class="meeting-strip"><p>'+label+' · your results</p><ol>'+shown.map(m=>
    '<li data-outcome="'+esc(m.result)+'"><b>'+esc(outcomes[m.result])+'</b><small>'+esc(m.games?.some(g=>g>0)?matchScore(m):roundName(m))+'</small></li>'
  ).join("")+'</ol></div>';
}
function fieldPosition(event) {
  if (!event.place || !event.field || event.field<event.place || event.field<2) return "";
  const position=(event.place-1)/(event.field-1);
  return '<div class="field-position" role="img" aria-label="'+esc(finishText(event))+'"><div class="field-track"><i style="left:'+
    (100*position)+'%"></i></div><div class="field-limits"><span>#1</span><span>#'+fmt(event.field)+'</span></div></div>';
}
function editorialCalendar(events) {
  const names=["J","F","M","A","M","J","J","A","S","O","N","D"];
  const bins=Array(12).fill(0);
  for(const e of events)bins[Number(e.date.slice(5,7))-1]++;
  const peak=Math.max(...bins,1);
  return '<div class="story-bars" aria-label="Monthly tournament counts">'+bins.map((n,i)=>{
    const label=editorialMonth.format(Date.UTC(2020,i,1))+" · "+pluralCount(n,"event");
    return '<div class="story-bar" aria-label="'+label+'" title="'+label+'"'+(n===peak?" data-peak":"")+
      ' style="--count:'+n/peak+'"><b>'+(n||"")+'</b><i></i><small>'+names[i]+"</small></div>";
  }).join("")+"</div>";
}
const pluralCount=(n,singular,plural=singular+"s")=>fmt(n)+" "+(n===1?singular:plural);
const rankRows=(list,render)=>'<ol class="story-leaders">'+list.map((row,i)=>{
  const rank=list.findIndex(r=>r.score===row.score)+1;
  return '<li><span class="place">#'+rank+'</span><b>'+esc(render(row))+'</b><small>'+esc(row.score)+'</small></li>';
}).join("")+"</ol>";
const evidenceHeading=(label)=>"<h3>"+esc(label)+"</h3>";
const topMatchesMethod="Only individual played matches count. Byes, intentional draws and team results are excluded.";
const legendMethod="Count one recorded Legend per tournament, grouped by the full normalized Legend name. The denominator is all tournament entries with a recorded Legend. Equal counts share a rank; tied names are listed alphabetically.";
const knownDeckEvidence=(events)=>editorialEventRows(events,e=>e.deck?.name || "Legend unreported");
const finishText=e=>"#"+fmt(e.place)+(e.field && e.place<=e.field?" of "+fmt(e.field):"");

function mostPlayedStory(p,known) {
  if(!known.length)return null;
  const lead=p.legends[0],ties=p.legends.filter(g=>g.length===lead.length);
  const five=p.legends.slice(0,5).map(g=>({...g,score:g.length}));
  const extra=p.legends.slice(5).filter(g=>g.length===five.at(-1).score).length;
  return {id:"identity",kicker:"Your Legend pool",title:ties.length>1?"Your most-played Legends tied":"Your most-played Legend",
    value:shortLegend(lead.label),unit:lead.length+" of "+known.length+" known decks",
    context:(ties.length>1?"Shared the lead with "+pluralCount(ties.length-1,"other Legend")+". ":"")+
      "A Legend was reported at "+known.length+" of "+p.events.length+" tournaments."+(extra?" "+pluralCount(extra,"more Legend")+" tied at the cutoff.":""),
    visual:rankRows(five,g=>shortLegend(g.label)),method:legendMethod+" Show up to five entries. Requires one known Legend.",
    evidence:()=>rankRows(p.legends.map(g=>({...g,score:g.length})),g=>g.label)+knownDeckEvidence(p.events)};
}

// Each row describes observations on real dates. Two Legends on the same day
// have no documented ordering and remain an unordered observation.
function legendTimeline(p,known) {
  const runs=[];
  for(const [day,events] of groupBy(known,e=>e.date)) {
    const legends=groups(events,e=>cleanLegend(e.deck.name),(_,entries)=>entries[0].deck.name)
      .sort((a,b)=>a.value.localeCompare(b.value,"en"));
    const key=legends.map(g=>g.value).join("|");
    const previous=runs.at(-1);
    if(previous?.key===key){previous.end=day;continue;}
    runs.push({key,start:day,end:day,single:legends.length===1,name:legends.map(g=>shortLegend(g.label)).join(" / ")});
  }
  if(runs.length<2)return null;
  const seen=new Map(), returns=[];
  let lastSingle=null;
  for(let i=0;i<runs.length;i++) {
    const row=runs[i];
    if(!row.single)continue;
    if(seen.has(row.key) && runs[lastSingle].key!==row.key)returns.push([seen.get(row.key),lastSingle,i]);
    seen.set(row.key,i);
    lastSingle=i;
  }
  const firstReturn=returns[0],last=firstReturn?.[2];
  const view=firstReturn?firstReturn.map(i=>runs[i]):runs.length<=4?runs:
    [runs[0],runs[Math.round((runs.length-1)/3)],runs[Math.round(2*(runs.length-1)/3)],runs.at(-1)];
  const chronology=rows=>'<ol class="story-timeline">'+rows.map(r=>'<li><time>'+esc(date(r.start)+(r.start!==r.end?" – "+date(r.end):""))+
    '</time><b>'+esc(r.name)+'</b></li>').join("")+"</ol>";
  const hero=returns.length ? runs[last].name : String(p.legends.length);
  return {id:"timeline",kicker:"Legend timeline",title:returns.length?"A familiar Legend returned":"The Legends you brought",
    value:hero,unit:returns.length?"back on "+date(runs[last].start):"Legends across your dated entries",
    context:known.length+" of "+p.events.length+" tournaments recorded your Legend. "+(view.length<runs.length ?"A chapter from your timeline. ":"")+
      "Dates mark tournament appearances.",visual:chronology(view),
    method:"Order known event Legends by tournament start date. Combine consecutive sightings of the same Legend and show their first and last dates. Different Legends recorded on the same day share one row without an inferred order. Events with missing Legends leave the intervening choice unknown. A return requires a different, individually identified Legend at an intervening date. Requires at least two distinct dated observations.",
    evidence:()=>chronology(runs)+knownDeckEvidence(p.events)};
}

function matchupStory(p) {
  const known=p.played.filter(m=>m.rivalDeck?.name);
  const rows=p.rivalLegends.map(g=>({...g,wins:count(g.items).W}));
  const maxWins=Math.max(0,...rows.map(r=>r.wins));
  if(!maxWins)return null;
  const winners=rows.filter(r=>r.wins===maxWins).sort((a,b)=>a.label.localeCompare(b.label,"en"));
  const qualified=rows.filter(r=>r.length>=2);
  // Compare exact fractions, preserving a tie even when the samples differ.
  const sorted=qualified.sort((a,b)=>b.wins*a.length-a.wins*b.length || b.length-a.length || a.label.localeCompare(b.label,"en"));
  const best=sorted[0];
  const tiedRates=best?sorted.filter(r=>r.wins*best.length===best.wins*r.length):[];
  const representative=winners[0];
  const rateLine=best?"Best win rate with 2+ meetings · "+shortLegend(best.label)+" "+pct(best.wins/best.length)+" ("+best.wins+"/"+best.length+")"+
    (tiedRates.length>1?", tied with "+pluralCount(tiedRates.length-1,"other Legend"):"")+".":"No Legend had two recorded meetings for a rate comparison.";
  const detail=()=>table(["Opposing Legend","Match wins","Played matches","Match win rate"],rows.map(r=>[r.label,r.wins,r.length,r.length>=2?pct(r.wins/r.length):"Below two meetings"]));
  return {id:"matchup",kicker:"Across the table",title:winners.length>1?"Your most-beaten Legends tied":"The Legend you beat most",
    value:shortLegend(representative.label),unit:pluralCount(maxWins,"match win")+" in "+pluralCount(representative.length,"meeting")+
      (winners.length>1?" · shared lead":""),
    context:rateLine+" Opponent Legend known in "+known.length+" / "+p.played.length+" matches.",visual:meetingStrip(representative.items),
    method:topMatchesMethod+" Group matches by the opposing full Legend name. Most beaten maximizes total match wins. Best match win rate maximizes W / (W + L + D) across Legends with two or more played matches. Equal totals or rates share the lead. For tied rates the larger sample is displayed first. Requires at least one match win with a named opposing Legend.",
    evidence:()=>detail()+editorialRoundRows(known)};
}

function lossLeaderStory(p,opponent) {
  const all=p.played.filter(m=>opponent ? m.rivalId && m.rival && !/^unknown(?: opponent)?$/i.test(m.rival) : m.rivalDeck?.name);
  const scored=new Set(p.scores);
  const withScore=all.filter(m=>scored.has(m));
  const gameMode=withScore.length>0;
  const sample=gameMode?withScore:all;
  const by=opponent ? m=>m.rivalId : m=>cleanLegend(m.rivalDeck.name);
  const rows=[...groupBy(sample,by)].map(([key,items])=>({
    key,items,label:opponent?items.at(-1).rival:items[0].rivalDeck.name,
    score:gameMode?items.reduce((sum,m)=>sum+m.games[1],0):count(items).L
  })).sort((a,b)=>b.score-a.score || a.label.localeCompare(b.label,"en") || String(a.key).localeCompare(String(b.key),"en"));
  if(!rows[0]?.score)return null;
  const leader=rows[0], tied=rows.filter(g=>g.score===leader.score);
  const name=opponent?leader.label:shortLegend(leader.label);
  const unit=(gameMode?"individual game":"match");
  const unitPlural=gameMode?"individual games":"matches";
  const label=opponent?"Opponent":"Opposing Legend";
  const title=opponent?(tied.length>1?"Your toughest opponents tied":"Your season nemesis"):
    (tied.length>1?"Your toughest Legends tied":"Your toughest opposing Legend");
  const coverage=gameMode?"Scores and "+(opponent?"opponents":"opposing Legends")+" known in "+sample.length+" of "+p.played.length+" played matches.":
    "Match losses shown. Game scores are unavailable for these "+pluralCount(all.length,"identified match","identified matches")+".";
  const crowded=tied.length>3;
  return {id:opponent?"nemesis":"tough-legend",kicker:opponent?"Season nemesis":"The hard matchup",title,
    value:crowded?pluralCount(tied.length,opponent?"opponent":"Legend"):name,
    unit:crowded?"tied at "+pluralCount(leader.score,unit,unitPlural)+" lost to each":pluralCount(leader.score,unit,unitPlural)+" lost in "+pluralCount(leader.items.length,"meeting")+(tied.length>1?" · shared lead":""),
    context:(!crowded && tied.length>1?pluralCount(tied.length,opponent?"opponent":"Legend")+" shared the highest total. ":"")+coverage,
    visual:crowded?'<div class="tie-roster"><p>Shared lead</p><ul>'+tied.slice(0,3).map(g=>'<li class="fit-name">'+esc(opponent?g.label:shortLegend(g.label))+'</li>').join("")+
      '</ul><small>+'+fmt(tied.length-3)+' more</small></div>':meetingStrip(leader.items),method:topMatchesMethod+" Group by "+(opponent?"provider-scoped opponent identifier. Historic OpenRift alias keys identify the printed tournament name; identity across providers is unverified":"the full normalized name of the opposing Legend")+
      ". Sum the opponent’s game wins from recorded nonempty scorelines, including games lost in matches the player won or drew. When no identified match has a game score, count lost matches and label the unit. Missing scorelines stay outside the sample. All groups tied at the largest positive total share the lead.",
    evidence:()=>table([label,"Meetings in sample",gameMode?"Individual games lost":"Matches lost"],rows.map(r=>[r.label,r.items.length,r.score]))+editorialRoundRows(sample)};
}

function streakStory(p) {
  const run=p.streak;
  if(run.length<2)return null;
  const first=run[0],last=run.at(-1);
  return {id:"streak",kicker:"Round by round",title:"Your longest winning streak",value:String(run.length),unit:"consecutive match wins",
    context:first.event.title+" · "+[first.phase,roundName(first)+"–"+roundName(last)].filter(Boolean).join(" · ")+". Tournament began "+date(first.event.date)+".",
    visual:editorialRun(run),method:topMatchesMethod+" Find the longest run of wins in consecutive numbered rounds in one event and phase. A loss, draw, bye, intentional draw, missing round, phase change or event boundary ends the run. Show the earliest recorded streak if tied. Requires two consecutive wins.",
    evidence:()=>editorialRoundRows(run)};
}

function regionalStory(p) {
  const events=p.honors.championships;
  if(!events.length)return null;
  const best=[...events].filter(e=>positive(e.place)).sort((a,b)=>a.place-b.place || a.date.localeCompare(b.date))[0] || events[0];
  const published=publishedRecord(best.published);
  const played=best.matches.filter(isPlayed);
  const wld=published?record(published)+" published W–L–D":played.length?series(played)+" played W–L–D":"Final record unreported";
  const qualification=String(p.year)==="2026" && /europe|north america/i.test(best.title);
  const earlier=p.honors.rqTop64.filter(e=>e.date<best.date);
  const invitationEvidence=qualification?"<p>In 2026 a Regional Qualifier Top 64 earned an invitation usable in Europe or North America. "+link("Riot’s championship announcement","https://playriftbound.com/en-us/news/organizedplay/2026-regional-championship-info/")+"</p>"+
    (earlier.length?evidenceHeading("Earlier indexed RQ Top 64 finishes")+editorialEventRows(earlier,e=>finishText(e)):""):"";
  return {id:"regional",kicker:"Regional Championship",title:best.place?"Your championship finish":"You played at the championship",
    value:best.place?"#"+fmt(best.place):String(events.length),unit:best.place && best.field>=best.place?"of "+fmt(best.field)+" players":best.place?"published finish":events.length===1?"championship appearance":"championship appearances",
    context:best.title+" · "+date(best.date)+".",field:fieldPosition(best),visual:editorialSplits([wld,...(best.deck?.name?[shortLegend(best.deck.name)]:[])]),
    method:"Use documented participation in the Regional Championship category. If several championships are covered, display the lowest published final place, then the earliest date. Read field size and published W–L–D from that event. When the organizer record is missing, count the individual played rounds separately. Invitation routes are not inferred from participation.",
    evidence:()=>editorialEventRows(events,e=>[e.place?finishText(e):"Finish unreported",e.published?record(e.published)+" published W–L–D":"Published record unreported",e.deck?.name].filter(Boolean).join(" · "))+
      editorialRoundRows(p.played.filter(m=>events.includes(m.event)))+invitationEvidence};
}

function otherSeasonStories(p) {
  const result=[],total=p.events.length;
  if(total>=2) {
    const peak=p.dateBins[0],peaks=p.dateBins.filter(g=>g.length===peak.length);
    result.push({id:"calendar",kicker:"The calendar",title:peaks.length===1?month(peak.label)+" was your month":"Your busiest months tied",
      value:String(peak.length),unit:(peak.length===1?"tournament":"tournaments")+" in "+month(peak.label),
      context:peaks.length===1?"That month accounted for "+peak.length+" of your "+total+" appearances.":peaks.map(g=>month(g.label)).join(", ")+" each reached that count.",
      visual:editorialCalendar(p.events),method:"Count indexed tournament appearances by calendar month in the season, including team events. List all months tied at the largest count. Requires two dated entries.",evidence:()=>editorialEventRows(p.events)});
  }
  const venue=p.stores[0],named=p.events.filter(e=>e.store);
  if(venue?.length>=3 && p.stores.filter(g=>g.length===venue.length).length===1) {
    result.push({id:"home",kicker:"Home table",title:"The venue you kept coming back to",value:String(venue.length),unit:"visits to "+venue.label,
      context:venue.length+" of "+named.length+" tournaments with a recorded venue.",visual:editorialSplits(venue.items.slice(0,3).map(e=>date(e.date))),
      method:"Count tournament appearances by recorded venue. Requires three appearances at the unique leading venue. Missing venue names stay outside the denominator.",evidence:()=>editorialEventRows(named,e=>e.store)});
  }
  // With limited opponent or Legend information, a finish still tells an
  // independently sourced story, including when a local event has a small field.
  const ranked=p.placements;
  const best=p.honors.bestMajor || p.comparables[0] || ranked[0];
  if(best && !p.honors.championships.includes(best)) {
    const major=p.honors.majorEvents.includes(best),ratio=validRatio(best);
    result.push({id:"finish",kicker:major?"The major circuit":"In the standings",title:major?"Your best major finish":ratio?"Your strongest field-relative finish":"Your best recorded placing",
      value:"#"+fmt(best.place),unit:ratio?"of "+fmt(best.field)+" players":"published place",context:best.title+" · "+date(best.date)+".",
      field:ratio?fieldPosition(best):"",visual:"",
      method:major?"Choose the lowest known absolute final place in an individual Regional Qualifier or Regional Championship. Showdowns and Pre-Regional events are outside the eligible pool.":
        ratio?"Minimize published place divided by field size among individual tournaments with both values. Requires one final place within a known field.":"Choose the lowest published place among individual tournaments with final standings.",
      evidence:()=>editorialEventRows(major?p.honors.majorEvents:ranked,e=>e.place?finishText(e):"Final place unreported")});
  }
  const sc=p.honors.scorecard;
  if(sc.sample)result.push({id:"scorecard",kicker:"The scorecard",title:"How your matches added up",value:record(sc),unit:"wins · losses · draws",
    context:sc.source+" · "+pluralCount(sc.sample,"match","matches")+".",visual:editorialSplits([pct(sc.rate)+" match win rate",sc.W+" / "+sc.sample+" won"]),
    method:scorecardMethod,evidence:()=>scorecardEvidence(p)});
  return result;
}
const scorecardMethod="Use individual played rounds when available. Divide match wins by W + L + D; byes, intentional draws and team results are excluded. If there are no played rounds, use complete records published for individual tournaments and retain organizer conventions for byes and draws. Never combine published and reconstructed records.";
function scorecardEvidence(p) {
  return p.played.length?editorialRoundRows(p.played):editorialEventRows(p.events.filter(e=>!isTeamEvent(e) && publishedRecord(e.published)),e=>record(e.published)+" published W–L–D");
}

function editorialStories(p) {
  const events=p.events,total=events.length;
  if(!total)return [];
  const known=events.filter(e=>e.deck?.name),lead=p.legends[0];
  const ties=lead?p.legends.filter(g=>g.length===lead.length):[];
  const legendCaption=lead?shortLegend(lead.label)+" · "+pluralCount(lead.length,"appearance")+" in "+pluralCount(known.length,"tournament")+" with a recorded Legend"+(ties.length>1?" · joint most played":" · most played"):"Your Legend is unreported.";
  const artMethod=" A recorded main-event Regional Championship appearance unlocks alternate Legend art for this season when that printing exists. All other seasons use the standard illustration.";
  const opening={id:"opening",kicker:p.year+" season opener",title:p.name+"’s season",value:String(total),
    unit:(p.premierOnly?"premier ":"")+(total===1?"tournament played":"tournaments played"),
    context:(events[0].date===events.at(-1).date?date(events[0].date):date(events[0].date)+" – "+date(events.at(-1).date))+", "+p.year+". "+legendCaption,
    visual:"",method:"Count one appearance per indexed tournament in the selected season and scope, including team events. A Legend was recorded at "+known.length+" of "+total+" tournaments. "+legendMethod+" The cover features the first tied leader alphabetically when the artwork is available. If no Legend is known, the cover uses the season artwork."+artMethod,
    evidence:()=>knownDeckEvidence(events)};
  const regional=regionalStory(p),streak=streakStory(p);
  const chapters=[mostPlayedStory(p,known),legendTimeline(p,known),matchupStory(p),lossLeaderStory(p,false),lossLeaderStory(p,true),streak,regional].filter(Boolean);
  const other=otherSeasonStories(p);
  const championship=Boolean(regional);
  const rich=total>=3 || p.played.length>=8;
  const wanted=total===1?(p.played.length>=4?3:2):rich?Math.min(8,Math.max(4,chapters.length+(championship?0:1))):3;
  const homeBase=p.stores[0]?.length>=total*.6;
  const topFinish=p.honors.bestMajor && p.honors.bestMajor.place<=64;
  const sortPriority=c=>({regional:110,timeline:100,identity:95,streak:90,matchup:85,"tough-legend":80,nemesis:75,
    finish:p.honors.bestMajor?73:62,home:homeBase && !topFinish?74:69,calendar:60,scorecard:55}[c.id]);
  const order={opening:0,calendar:1,home:2,identity:3,timeline:4,scorecard:5,matchup:6,"tough-legend":7,nemesis:8,streak:9,finish:10,regional:11};
  const selected=[...chapters,...other].sort((a,b)=>sortPriority(b)-sortPriority(a)).slice(0,wanted).sort((a,b)=>order[a.id]-order[b.id]);
  const highlightIds=[regional && "regional",topFinish && "finish",p.streak.length>=5 && "streak",
    p.legends.length>=4 && "timeline",homeBase && "home",p.streak.length>=2 && "streak"];
  const highlight=highlightIds.map(id=>selected.find(c=>c.id===id)).find(Boolean);
  if(highlight && selected.at(-1)!==highlight){
    selected.splice(selected.indexOf(highlight),1);
    selected.push(highlight);
  }
  const h=p.honors, sc=h.scorecard;
  const final={id:"final",highlightId:(regional || selected.at(-1))?.id,kicker:"Your season card",title:h.title,value:h.rank,
    unit:"",context:p.name+" · "+p.year+" · "+pluralCount(total,"tournament"),visual:"",
    method:scorecardMethod+" "+sc.source+" · "+record(sc)+" W–L–D across "+pluralCount(sc.sample,"match","matches")+" from "+pluralCount(sc.events,"tournament")+". "+legendMethod+
      " The personal title and Wrapped rank use the indexed season. "+h.titleReason+" "+h.rankReason+
      " Major finish is the lowest published final place at an eligible Regional Qualifier or Regional Championship. Tags use confirmed solo results. A main needs three appearances, at least 60% of known Legends and Legend coverage in at least half the eligible events."+artMethod,
    evidence:()=>(h.tags.length?evidenceHeading("Season tags")+h.tags.map(t=>'<details><summary>'+esc(t.label)+'</summary><p>'+esc(t.reason)+'</p>'+
      editorialEventRows(t.events,e=>[e.deck?.name,e.place?finishText(e):"",e.category].filter(Boolean).join(" · "))+'</details>').join(""):"")+
      evidenceHeading("Season appearances and Legends")+knownDeckEvidence(events)+evidenceHeading("Win rate")+scorecardEvidence(p)+
      (h.majorEvents.length?evidenceHeading("Regional Qualifiers and Championships")+editorialEventRows(h.majorEvents,e=>[majorKind(e),e.place?finishText(e):"Final place unreported"].join(" · ")):"")};
  return [opening,...selected,final];
}


"use strict";

const $=id=>document.getElementById(id);
const examples=JSON.parse($("examples").textContent);
const int=new Intl.NumberFormat("en-US");
const decimal=new Intl.NumberFormat("en-US",{maximumFractionDigits:1});
const dt=new Intl.DateTimeFormat("en",{month:"short",day:"numeric",timeZone:"UTC"});
const mt=new Intl.DateTimeFormat("en",{month:"long",timeZone:"UTC"});
const wd=new Intl.DateTimeFormat("en",{weekday:"long",timeZone:"UTC"});
const outcomes={W:"Win",L:"Loss",D:"Draw",B:"Bye",ID:"Intentional draw"};
const imports=new Map();
const enrichments=new Map();
let profiles=[...examples],profile,cards=[],chapter=0,reading=false;
const fmt=x=>typeof x==="number"?int.format(x):String(x??"—");
const pct=x=>Number.isFinite(x)?decimal.format(x*100)+"%":"—";
const record=r=>r?[r.W,r.L,r.D].join("–"):"—";
const matchScore=m=>m.games?m.games.slice(0,m.games[2]>0?3:2).join("–"):"—";
const validRatio=e=>e.field&&e.place&&e.place<=e.field?e.place/e.field:null;
const esc=text=>String(text??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const date=x=>dt.format(new Date(x));
const month=x=>mt.format(new Date(x+"-01"));
const roundName=m=>m.roundLabel||"R"+fmt(m.round);
const series=matches=>record(count(matches));

function safeUrl(url){
  if(typeof url!=="string")return null;
  try {
    const dst=new URL(url);
    return dst.protocol==="https:"?dst.href:null;
  }catch{return null;}
}
function link(text,url){
  const href=safeUrl(url);
  return href?'<a href="'+esc(href)+'" target="_blank" rel="noopener noreferrer">'+esc(text)+'</a>':esc(text);
}
const note=text=>'<p class="notes">'+esc(text)+'</p>';
const stats=items=>items.map(([value,label])=>'<div><strong>'+esc(fmt(value))+'</strong><span>'+esc(label)+'</span></div>').join("");
const chips=items=>'<div class="chip-list">'+items.map(x=>'<span class="chip">'+esc(x)+'</span>').join("")+'</div>';
function table(columns,rows){
  const headings=columns.map(x=>'<th scope="col">'+esc(x)+'</th>').join("");
  const content=rows.map(row=>'<tr>'+row.map(x=>'<td>'+esc(fmt(x))+'</td>').join("")+'</tr>').join("");
  return '<div class="table-wrap"><table class="detail-table"><thead><tr>'+headings+'</tr></thead><tbody>'+content+'</tbody></table></div>';
}
function bars(rows,label){
  const max=Math.max(1,...rows.map(row=>row.length));
  return '<div class="bar-list">'+rows.map(row=>'<div class="bar-row"><span>'+esc(label(row))+
    '</span><div class="bar-track" aria-hidden="true"><i style="--bar:'+Math.round(row.length/max*100)+'%"></i></div><b>'+
    fmt(row.length)+'</b></div>').join("")+'</div>';
}
function trail(matches){
  return '<div class="run-list">'+matches.map(m=>'<span class="chip" data-result="'+m.result+'" title="'+
    esc((m.rival || outcomes[m.result])+" · "+matchScore(m))+'">'+esc(roundName(m))+" · "+
    esc(m.result)+(m.games?" "+esc(matchScore(m)):"")+'</span>').join("")+'</div>';
}

function makeCards(p){
  const list=[];
  const add=(id,name,title,figure,unit,summary,values=[],details="",tone="gold")=>
    list.push({id,name,title,figure:fmt(figure),unit,summary,values,details,tone});

  const events=p.events.length;
  const reported=p.published;
  const logs=p.roundCoverage;
  const played=p.played.length;
  const r=p.record;
  const best=p.placements[0];
  const relative=p.comparables[0];
  const bestRun=p.events.filter(e=>!isTeamEvent(e)&&e.matches.some(isPlayed)).sort((a,b)=>
    (a.place??Infinity)-(b.place??Infinity)||b.matches.length-a.matches.length||(b.field??0)-(a.field??0))[0];

  add("year","Your year","Your year in Riftbound",p.year,"Riftbound Wrapped",
    p.name+" across "+events+" "+(events===1?"tournament":"tournaments")+".",
    [[events,"tournaments played"],[played,"matches with round results"],[p.legends.length,"known Legends"]],
    note("From "+date(p.days[0])+" to "+date(lastOf(p.days))+", "+p.year+". Open the event list for standings, scores and sources."),"gold");

  if(reported.events||played){
    const value=reported.events?reported:r;
    add("record","Record","Your match record",record(value),reported.events?"Published wins · losses · draws":"Round wins · losses · draws",
      reported.events?"Standings from "+reported.events+" events. Results are reported using each organizer's scoring convention.":"Each win, loss and draw comes from a reported round.",
      [[record(r),"wins · losses · draws in played rounds"],[r.B,"byes"],[r.ID,"intentional draws"]],
      note("Round results are available for "+logs+" of "+events+" events. The standings may also include byes and team results."),"blue");
  }

  if(p.days.length){
    const byWeekday=groups(p.events,e=>wd.format(new Date(e.date)));
    const dates=[...p.dateBins].sort((a,b)=>a.label.localeCompare(b.label));
    add("calendar","Calendar","Your tournament calendar",p.days.length,"recorded event days",
      date(p.days[0])+" through "+date(lastOf(p.days))+".",
      [[p.dateBins.filter(g=>g.length===p.dateBins[0].length).map(g=>month(g.label)).join(" / "),"busiest month(s)"],[byWeekday.filter(g=>g.length===byWeekday[0].length).map(g=>g.label).join(" / "),"most frequent day(s)"],...(p.longestBreak===null?[]:[[p.longestBreak,"longest gap in days"]])],
      bars(dates,row=>month(row.label)),"lilac");
  }

  if(p.cities.length||p.countries.length||p.stores.length){
    const shown=[...new Set(p.events.map(e=>e.city).filter(Boolean))];
    add("travel","Travel","Where you played",p.cities.length||p.countries.length,p.cities.length?"documented cities":"documented countries",
      (shown.length?shown:p.countries.map(g=>g.label)).join(" · "),
      [[p.countries.length,"countries represented"],...(p.stores.length?[[p.stores[0].label,"most visited venue"]]:[])],
      table(["Country","Events"],p.countries.map(g=>[g.label,g.length])),"green");
  }

  if(p.sets.length){
    add("sets","Sets","Your year by set",p.sets.length,"sets with recorded events","For each known set, the record comes from the published event standings.",
      [[p.sets.reduce((sum,g)=>sum+g.length,0),"events with a known set"]],
      table(["Set","Events","Published record","Best place"],[...p.sets].sort((a,b)=>a.items[0].date.localeCompare(b.items[0].date)).map(g=>{
        const positions=g.items.map(e=>e.place).filter(Boolean),s=sumPublished(g.items);
        return [g.label,g.length,s.events?record(s):null,positions.length?"#"+fmt(Math.min(...positions)):null];
      })),"pink");
  }

  if(p.categories.length||p.formats.length){
    add("formats","Formats","The circuits you played",p.categories.length||p.formats.length,p.categories.length?"event categories":"formats",
      "How the recorded events break down.",p.formats.map(g=>[g.length,g.label]),
      chips(p.categories.map(g=>g.label+" · "+g.length)),"blue");
  }

  if(p.legends.length){
    const lead=p.legends[0],known=p.legends.reduce((n,g)=>n+g.length,0);
    const tied=p.legends.filter(g=>g.length===lead.length);
    add("legend","Legends","Your Legends",tied.length>1?tied.length:shortLegend(lead.label),tied.length>1?"tied for most played":"most played Legend",
      tied.length>1?tied.map(g=>shortLegend(g.label)).join(" · "):lead.label+" appeared at "+lead.length+" of "+known+" events with a recorded Legend.",
      [[p.legends.length,"distinct Legends"],[known+"/"+events,"events with a known Legend"],[p.switches,"changes between consecutive tournaments"]],
      table(["Legend","Events","Published record","Events with a record"],p.legends.map(g=>{const s=sumPublished(g.items);return [g.label,g.length,s.events?record(s):null,s.events+" / "+g.length];})),"pink");
  }

  if(p.scores.length){
    const wins=p.scores.filter(m=>m.result==="W");
    const a=wins.filter(m=>m.games[0]===2&&m.games[1]===0&&!(m.games[2]>0)).length;
    const b=wins.filter(m=>m.games[0]===2&&m.games[1]===1&&!(m.games[2]>0)).length;
    const one=wins.filter(m=>m.games[0]===1&&m.games[1]===0&&!(m.games[2]>0)).length;
    add("scores","Game scores","How you won",a+" / "+b,"2–0 wins / 2–1 wins","The most frequent recorded score was "+p.scoreRows[0].label+".",
      [[p.scores.length+" / "+played,"matches with a game score"],[one,"1–0 wins"]],
      bars(p.scoreRows,g=>g.label),"green");
    add("games","Games","Inside the matchup",p.games.wins+"–"+p.games.losses,"Recorded games won · lost",
      "Game counts from "+p.scores.length+" match scores at the covered events.",
      [[p.games.wins-p.games.losses,"game differential"],[p.games.draws,"individual game draws reported"]],
      note("Game-draw totals were supplied for "+p.games.knownDraws+" of "+p.scores.length+" match scores."),"blue");
  }

  if(played){
    add("streak","Streaks","Your longest run",p.streak.length,"wins in a row at one event",
      p.streak.length?p.streak[0].event.title+"." : "The match logs show your tournament sequences.",
      [[p.unbeaten.length,"longest unbeaten run"],[p.lossStreak.length,"longest losing run"]],
      trail(p.streak.slice(0,20))+note("Calculated within individual events with round logs. Byes and intentional draws are kept separate."),"gold");
    if(p.withinAfterLoss.length||p.bestRecovery){
      const c=p.bestRecovery,x=count(p.withinAfterLoss);
      add("recovery","Comebacks","How you bounced back",c?record(c.last):record(x),c?"record after the turning point":"next match after a loss",
        c?c.event.title+" · "+record(c.first)+" through round "+c.after+".":"Your next match after a loss at the same event.",
        [[x.W,"wins after losses"],[p.withinAfterLoss.length,"losses with a recorded next match"]],c?trail(c.event.matches):"","pink");
    }
    add("open-close","Openers and closers","First and last matches",p.closers.W+"/"+p.hasEnds,"final matches won",
      "The first and last played match at each tournament with a round log.",
      [[record(p.starters),"opening record"],[record(p.closers),"closing record"]],"","green");
  }

  if(best){
    const knownDay2=p.events.filter(e=>typeof e.qualifierDay2==="boolean");
    const top8=p.placements.filter(e=>e.field>=8&&e.place<=8).length;
    const wins=p.placements.filter(e=>e.place===1).length;
    add("finish","Best finish","Your best placing","#"+fmt(best.place),"place",
      best.title+(best.field?" · "+fmt(best.field)+" in the published field.":"."),
      [[wins,"event wins"],[top8,"top 8 finishes"],...(knownDay2.length?[[knownDay2.filter(e=>e.qualifierDay2).length+"/"+knownDay2.length,"known Day 2 conversions"]]:[])],
      (relative?note("Best relative finish was top "+pct(validRatio(relative))+" at "+relative.title+". Field size uses "+relative.fieldSource+"."):"")+
      table(["Event","Place","Field","Top share"],p.placements.slice(0,10).map(e=>[e.title,"#"+fmt(e.place),e.field,pct(validRatio(e))])),"lilac");
  }

  if(bestRun){
    const swiss=[...bestRun.standings].reverse().find(s=>s.type?.toUpperCase().includes("SWISS"));
    const cut=bestRun.matches.filter(m=>m.type?.includes("ELIMINATION")&&isPlayed(m));
    add("run","Round by round","Your featured run",bestRun.place?"#"+fmt(bestRun.place):series(bestRun.matches),bestRun.place?"place":"record in played matches",
      bestRun.title+" · "+series(bestRun.matches)+" in matches played.",
      [...(swiss?[["#"+fmt(swiss.rank),"Swiss finish"]]:[]),...(cut.length?[[series(cut),"Top Cut record"]]:[]),[count(bestRun.matches).B,"byes"]],
      trail(bestRun.matches)+table(["Round","Phase","Opponent","Result","Score","Table"],bestRun.matches.map(m=>[roundName(m),m.phase,m.rival,outcomes[m.result],matchScore(m),m.table])),"gold");
  }

  if(p.byPhase.length){
    add("phases","Phases","Swiss and elimination",p.byPhase.reduce((n,g)=>n+g.length,0),"matches with a known phase",
      "Results by stage in the available round logs.",p.byPhase.map(g=>[series(g.items),g.label]),bars(p.byPhase,g=>g.label),"blue");
  }

  if(p.recordedTables.length){
    const top=p.recordedTables[0];
    add("tables","Tables","Your highest table",top.table,"best recorded table",top.event.title+" · "+roundName(top)+".",
      [[p.recordedTables.filter(m=>m.table<=10).length,"matches at tables 1–10"],[p.recordedTables.length,"matches with a table number"]],
      table(["Event","Round","Table","Result"],p.recordedTables.slice(0,8).map(m=>[m.event.title,roundName(m),m.table,outcomes[m.result]])),"green");
  }

  if(p.rivals.length){
    const repeats=p.rivals.filter(g=>g.length>1),show=repeats.length?repeats:p.rivals;
    add("rivals","Opponents","Across the table",p.rivals.length,"opponents",
      repeats.length?"The most frequent opponent was "+repeats[0].label+".":"Players you faced this season.",
      [[repeats.length,"repeat opponents within a source"]],
      table(["Opponent","Matches","W–L–D"],show.slice(0,10).map(g=>[g.label,g.length,series(g.items)]))+
      note("Opponents are grouped by a source's player ID or published name."),"pink");
  }

  if(p.rivalLegends.length){
    const lead=p.rivalLegends[0];
    add("matchups","Matchups","Legends you faced",shortLegend(lead.label),"most frequent opposing Legend",
      lead.label+" appeared in "+lead.length+" matches.",[[p.rivalLegends.length,"different opposing Legends"],[p.mirrors.length,"confirmed mirrors"]],
      table(["Opposing Legend","Matches","W–L–D"],p.rivalLegends.slice(0,12).map(g=>[g.label,g.length,series(g.items)])),"blue");
  }

  if(p.mirrors.length){
    add("mirrors","Mirrors","Same Legend, both sides",p.mirrors.length,"confirmed mirror matches","Matches where both recorded Legends match.",
      [[series(p.mirrors),"mirror record"]],table(["Event","Round","Legend","Score"],p.mirrors.slice(0,10).map(m=>[m.event.title,roundName(m),m.ownDeck.name,matchScore(m)])),"lilac");
  }

  if(p.rated.length){
    const recent=lastOf(p.rated);
    add("ratings","Ratings","Recorded rating updates",decimal.format(recent.rating),"latest reported rating",recent.title+".",
      [[p.rated.length,"events with a rating update"]],
      table(["Event","Rating","Peak","Source"],p.rated.map(e=>[e.title,decimal.format(e.rating),e.peak==null?null:decimal.format(e.peak),e.ratingSource]))+
      note("Snapshots come from the named sources and can use different scales."),"lilac");
  }

  if(events)seasonExtras(p,add);
  return list;
}

function renderSources(){
  const p=profile;
  $("source-count").textContent=p.events.length;
  const rows=p.events.map(e=>'<tr><td>'+link(e.title,e.url)+'</td><td>'+esc(date(e.date))+
    '</td><td>'+esc(fmt(e.place?("#"+fmt(e.place)+(e.field?" / "+fmt(e.field):"")):null))+
    '</td><td>'+esc(record(e.published))+'</td><td>'+esc(e.source)+(e.sourceUrls||[]).filter(url=>url!==e.url).map(url=>" · "+link("Additional results",url)).join("")+(e.premierUrl && e.premierUrl!==e.roundUrl?" · "+link("Tournament results",e.premierUrl):"")+(e.roundUrl?" · "+link("Round log",e.roundUrl):e.roundSource?" · "+esc(e.roundSource):"")+
    '</td></tr>').join("");
  const entryLists=(p.registrations||[]).map(r=>"<li>"+link(r.title,r.url)+" · "+esc(r.date)+"</li>").join("");
  const refs=(p.references||[]).map(r=>'<li>'+link(r.label,r.url)+'</li>').join("");
  $("source-content").innerHTML=(p.riotId?note("Featured Riot ID: "+p.riotId+". The tournament names match this player’s public results. Account ownership is unconfirmed."):note(p.archive?"These results belong to the name used at the tournaments below.":"These results come from the tournaments you added."))+
    '<div class="table-wrap"><table class="detail-table"><thead><tr><th>Event</th><th>Date</th><th>Place</th><th>Published W–L–D</th><th>Sources</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
    (refs?'<ul class="source-list">'+refs+'</ul>':"")+(entryLists?"<h3>On the entry list</h3><p>These events have yet to publish a result for you.</p><ul>"+entryLists+"</ul>":"");
}

const selectedImports=()=>[...imports.values()].filter(e=>e.select.value);
function updateYear(){
  const previous=$("year").value;
  const years=[...new Set(selectedImports().map(e=>e.date.slice(0,4)))].sort().reverse();
  $("year").replaceChildren(...(years.length?years.map(y=>new Option(y,y)):[new Option("Choose a player","")]));
  if(years.includes(previous))$("year").value=previous;
  $("year").disabled=!years.length;
  $("generate").disabled=reading||!years.length;
}
function addTournament(input){
  const t=checkTournament(input),key=eventKey(t);
  const upstream=t.source?.upstreamEventId;
  const duplicateSource=upstream!=null && t.source.upstreamProvider && [...imports.values()].some(entry=>
    entry.t.source?.upstreamProvider===t.source.upstreamProvider && String(entry.t.source.upstreamEventId)===String(upstream));
  if(imports.has(key)||duplicateSource)throw new Error("This tournament is already loaded.");
  const players=Object.entries(t.players).filter(([,p])=>asText(p?.name) && !p.registrationOnly).sort(([,a],[,b])=>a.name.localeCompare(b.name,"en"));
  if(!players.length)throw new Error("The tournament has no named players with a recorded appearance.");
  const row=document.createElement("div"),select=document.createElement("select"),label=document.createElement("label");
  row.className="import-row";
  select.id="import-player-"+imports.size;
  label.htmlFor=select.id;
  const day=eventDate(t.date);
  label.textContent=(asText(t.name)||"Event "+t.id)+" · "+day;
  select.append(new Option("Skip tournament",""));
  for(const [id,p] of players)select.append(new Option(p.name+" ("+id+")",id));
  select.addEventListener("change",updateYear);
  row.append(label,select);
  $("import-list").append(row);
  imports.set(key,{t,select,date:day});
}
function addMetadata(input){
  if(!Array.isArray(input.events))throw new Error("Metadata must include an events array.");
  for(const e of input.events){
    if(!asText(e?.eventKey))continue;
    const list=e.decklist;
    const decklist=list&&safeUrl(list.url)?{url:list.url,source:asText(list.source),partial:list.partial===true,
      sections:Array.isArray(list.sections)?list.sections.filter(r=>Array.isArray(r)&&asText(r[0])&&isInt(r[1])):[]}:null;
    enrichments.set(e.eventKey,{...e,decklist});
  }
}
async function uploadFiles(event){
  const input=event.target,errors=[];
  let loaded=0;
  reading=true;
  input.disabled=true;
  updateYear();
  for(const file of input.files){
    try{
      if(file.size>64*1024*1024)throw new Error("The file is larger than 64 MB.");
      const json=JSON.parse(await file.text());
      if(json?.kind==="riftbound-wrapped-metadata")addMetadata(json);
      else addTournament(json);
      loaded++;
    }catch(error){errors.push(file.name+" · "+(error instanceof SyntaxError?"Invalid JSON.":error.message));}
  }
  $("import-status").textContent=[loaded?loaded+" files loaded.":"",...errors].filter(Boolean).join(" ");
  input.value="";
  input.disabled=false;
  reading=false;
  updateYear();
}
function updatePlayers(){
  renderLocalOptions("");
}
function generateProfile(){
  const year=$("year").value,entries=selectedImports().filter(e=>e.date.startsWith(year+"-"));
  if(!entries.length)return;
  const names=new Set();
  for(const e of entries){
    const name=asText(e.t.name);
    if(!name)continue;
    const key=e.date+":"+name.toLowerCase();
    if(names.has(key)){
      $("import-status").textContent="Two files have the same event name and date. Skip one copy.";
      return;
    }
    names.add(key);
  }
  const events=entries.map(({t,select})=>projectTournament(t,select.value,enrichments.get(eventKey(t))));
  const latest=[...events].sort((a,b)=>b.date.localeCompare(a.date))[0];
  profiles=[...examples,{key:"import",name:latest.player,year,events,refreshedAt:new Date().toISOString(),scope:events.length+" imported events"}];
  updatePlayers();
  switchProfile("import");
  $("import-dialog").close();
  $("announce").textContent="Wrapped created.";
}


"use strict";

let chapters = [];
let statsProfile;
function stamp(p) {
  const value = p.refreshedAt || (p.sample ? "2026-12-02" : null);
  return value ? new Date(value).toLocaleDateString("en-US",{year:"numeric",month:"short",day:"numeric",timeZone:"UTC"}) : "date unavailable";
}
function coverage(p) {
  return date(p.days[0]) + " – " + date(lastOf(p.days)) + ", " + p.year + " · " +
    (p.stale ? "Cached summary · " : p.sample || p.archive ? "Updated " : "Imported ") + stamp(p);
}
function landing() {
  initializeLanding();
  $("landing").hidden=false;
  $("reader").hidden=true;
  syncStoryPlayback();
  const url = new URL(location.href);
  url.searchParams.delete("archive"); url.searchParams.delete("player"); url.searchParams.delete("scope"); url.searchParams.delete("art");
  try { history.replaceState(null,"",url); } catch {}
  window.scrollTo(0,0);
}
let landingReady=false;
function initializeLanding() {
  if(landingReady)return;
  landingReady=true;
  const storageKey = "wrapped.landingFan";
  let previous = [];
  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey));
    if (Array.isArray(saved)) previous = saved;
  } catch {}

  function pick(pool) {
    return pool[Math.floor(Math.random() * pool.length)];
  }
  const center = pick(cardLibrary.overnumbers.filter(card => card.code !== previous[1]));
  const backdrop = cardLibrary.backdrops[center.name.toLowerCase().replace(/[^a-z0-9]/g, "")];
  const artwork = backdrop?.alternate || backdrop?.standard;
  if (artwork) $("landing").style.setProperty("--hero-art", 'url("' + artwork.src + '")');
  const sides = cardLibrary.cards.filter(card => card.name !== center.name);
  const left = pick(sides.filter(card => card.code !== previous[0]));
  const right = pick(sides.filter(card => card.name !== left.name && card.code !== previous[2]));
  const fan = [left, center, right];
  try { sessionStorage.setItem(storageKey, JSON.stringify(fan.map(card => card.code))); } catch {}
  $("fan").replaceChildren(...fan.map(card => {
    const img = new Image();
    img.alt = "";
    img.draggable = false;
    img.dataset.printing = card.printing || card.code;
    img.src = card.src;
    if (card !== center) return img;
    const surface = document.createElement("span");
    surface.className = "foil-card";
    const spectrum = document.createElement("span");
    spectrum.className = "foil-spectrum";
    const shine = document.createElement("span");
    shine.className = "foil-shine";
    surface.append(img, spectrum, shine);
    return surface;
  }));
  installGlass();
}

function installGlass() {
  const canTrack = matchMedia("(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)");
  const poster = document.querySelector(".poster");
  const foil = poster.querySelector(".foil-card");
  const spectrum = foil.querySelector(".foil-spectrum");
  const shine = foil.querySelector(".foil-shine");
  let frame=0, clientX=0, clientY=0;
  function reset() {
    cancelAnimationFrame(frame);
    frame=0;
    for (const layer of [foil,spectrum,shine]) layer.style.removeProperty("transform");
  }
  function draw() {
    frame=0;
    const box=poster.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x=2*(clientX-box.left)/box.width-1, y=2*(clientY-box.top)/box.height-1;
    foil.style.transform="perspective(850px) translateY(-4%) rotateZ(2deg) rotateX("+(-10*y)+"deg) rotateY("+16*x+"deg)";
    spectrum.style.transform="translate3d("+(-x*16)+"%,"+(-y*12)+"%,0)";
    shine.style.transform="translate3d("+x*15+"%,"+y*15+"%,0)";
  }
  poster.addEventListener("pointermove",event=>{
    if (!canTrack.matches || event.pointerType!=="mouse") return;
    clientX=event.clientX;clientY=event.clientY;
    if (!frame) frame=requestAnimationFrame(draw);
  },{passive:true});
  poster.addEventListener("pointerleave",reset);
  window.addEventListener("blur",reset);
  canTrack.addEventListener("change",reset);
}
function switchProfile(key, requestedScope, openStory=true, prepared) {
  const data=profiles.find(p=>p.key===key);
  if(!data)return;
  const majorEvents=data.events.filter(e=>e.premier || /regional|showdown|national (open|major)|premier|championship|invitational|major open|circuit final/i.test(e.category||""));
  const mix=majorEvents.length>0 && majorEvents.length<data.events.length;
  const incoming=new URLSearchParams(location.search);
  const scope=requestedScope || ((incoming.get("archive")===key||incoming.get("player")===key)?incoming.get("scope"):null);
  const premier=mix && scope==="premier";
  $("scope-control").hidden=!mix;
  $("season-scope").value=premier?"premier":"all";
  profile=prepared && !premier ? prepared : computeProfile({...data,events:premier?majorEvents:data.events,premierOnly:premier});
  cards=editorialStories(profile);
  resetStoryDeck();
  $("story-dialog").setAttribute("aria-label","Season story for "+profile.name);
  $("progress").innerHTML=cards.map((c,i)=>'<button data-index="'+i+'" aria-label="'+esc("Story "+(i+1)+", "+c.kicker)+'"><span class="time-track" aria-hidden="true"></span></button>').join("");
  const url=new URL(location.href);
  url.searchParams.delete("player"); url.searchParams.delete("archive");
  url.searchParams.delete("scope");
  url.searchParams.delete("art");
  if(premier&&key!=="import")url.searchParams.set("scope","premier");
  if(key!=="import")url.searchParams.set(data.archive?"archive":"player",key);
  try { history.replaceState(null,"",url); } catch {}
  const hosted=key!=="import" && /^https?:$/.test(location.protocol);
  $("copy-season").hidden=$("season-link").hidden=!hosted;
  $("season-link").href=location.href;
  $("copy-season").textContent="Copy link";
  setView(!openStory);
  showChapter(0);
}
function showStats() {
  $("landing").hidden=true;
  $("reader").hidden=false;
  $("all").hidden=false;
  if (statsProfile===profile) return;
  statsProfile=profile;
  chapters=makeCards(profile);
  $("season-card-name").textContent=profile.name;
  $("season-card-year").textContent=profile.year;
  $("season-card-scene").innerHTML=closingPortrait(portraitSummary(profile),"season-card-title");
  $("snapshot-info").textContent=coverage(profile);
  $("collection-count").textContent=profile.name+" · "+profile.year;
  $("collection").innerHTML=chapters.map((c,i)=>'<button class="metric" data-stat="'+i+'"><span>'+esc(c.name)+'</span><strong>'+esc(c.figure)+'</strong><small>'+esc(c.unit)+'</small></button>').join("");
  $("source-count").textContent=profile.events.length;
  $("source-content").replaceChildren();
  $("story-methods").replaceChildren();
  renderOpenEvidence();
  fitNames($("season-card"));
  window.scrollTo(0,0);
}
function renderOpenEvidence() {
  const methods=$("story-methods"), sources=$("source-content");
  if (methods.parentElement.open && !methods.hasChildNodes()) {
    methods.innerHTML=cards.map(c=>
      "<details><summary>"+esc(c.kicker)+"</summary><p>"+esc(c.method)+"</p>"+c.evidence()+"</details>"
    ).join("");
  }
  if ($("evidence").open && !sources.hasChildNodes()) {
    renderSources();
    sources.insertAdjacentHTML("beforeend",profile.events.filter(e=>e.matches.length).map(e=>
      '<details><summary>'+esc(e.title)+' · '+esc(e.date)+' · '+e.matches.length+' rounds</summary>'+table(["Round","Phase","Opponent","Result","Games"],e.matches.map(m=>[roundName(m),m.phase,m.rival,outcomes[m.result],matchScore(m)]))+'</details>'
    ).join(""));
  }
}
$("evidence").addEventListener("toggle", renderOpenEvidence);
$("story-methods").parentElement.addEventListener("toggle", renderOpenEvidence);
function setView(all){
  const dialog=$("story-dialog");
  if (all) {
    if (dialog.open) { alignDeck(); dialog.close(); }
    showStats();
  } else if (!dialog.open) {
    dialog.showModal();
    alignDeck();
  }
  syncStoryPlayback();
}
function portraitSummary(p){
  const {scorecard,bestMajor,rank,tags}=p.honors;
  const lead=p.legends[0];
  const tied=lead && p.legends.filter(g=>g.length===lead.length).length>1;
  const known=p.legends.reduce((n,g)=>n+g.length,0);
  const from=p.days[0], to=p.days.at(-1);
  return {
    illustration:backgroundForProfile(p),
    legend:lead?.label || "",
    legendLabel:tied?"Joint most-played Legend":"Most-played Legend",
    legendSample:lead?lead.length+" of "+known:"",
    appearanceLabel:known===1?"appearance":"appearances",
    period:(from===to?date(from):date(from)+" – "+date(to))+", "+p.year,
    title:p.honors.title,rank,emblem:cardLibrary.emblems[rank],tags,
    tournamentCount:fmt(p.events.length),
    tournamentLabel:(p.premierOnly?"premier ":"")+"tournament"+(p.events.length===1?"":"s")+" played",
    scorecard, rate:pct(scorecard.rate),
    hasRate:scorecard.sample>0,
    scoreLabel:scorecard.sample?record(scorecard)+" W–L–D":"Match record unavailable",
    sourceLabel:scorecard.sample?scorecard.source+" · "+fmt(scorecard.sample)+" match result"+(scorecard.sample===1?"":"s")+
      " from "+scorecard.events+" "+(scorecard.events===1?"event":"events"):"",
    majorValue:bestMajor?"#"+fmt(bestMajor.place)+(bestMajor.field?" of "+fmt(bestMajor.field):""):"No indexed finish",
    majorLabel:bestMajor?.title || ""
  };
}
function storyPortrait(art, caption, year) {
  const visual = art
    ? '<img alt="" src="'+esc(art.src)+'" data-printing="'+esc(art.printing)+'" style="object-position:50% '+(100*(art.focusY ?? .35))+'%">'
    : '<span aria-hidden="true" class="neutral-year">'+esc(year)+'</span>';
  return '<figure class="chapter-portrait"><div class="portrait-window">'+visual+'</div>'+(caption?'<figcaption>'+caption+'</figcaption>':'')+'</figure>';
}
function openingPortrait(c,s){
  const caption=s.legend
    ? '<span>'+esc(s.legendLabel)+'</span><b>'+esc(s.legend)+'</b><small>'+esc(s.legendSample+' '+s.appearanceLabel)+'</small>'
    : '<span>No Legend reported</span>';
  return storyPortrait(s.illustration,caption,profile.year)+
    '<div class="chapter-copy"><p class="story-kicker">'+esc(c.kicker)+'</p><h2 id="chapter-title">'+esc(c.title)+'</h2>'+
    '<div class="opening-total"><strong>'+esc(s.tournamentCount)+'</strong><span>'+esc(s.tournamentLabel)+'</span></div>'+
    '<p class="season-period">'+esc(s.period)+'</p></div>';
}
function metricChapter(c) {
  let art = null;
  if (c.id === "identity") art = backgroundForProfile(profile);
  if (c.id === "matchup" || c.id === "tough-legend") {
    const matches = profile.rivalLegends.filter(group => shortLegend(group.label) === c.value);
    if (matches.length === 1) {
      const key = matches[0].label.toLowerCase().replace(/[^a-z0-9]/g,"");
      art = cardLibrary.backdrops[key]?.standard;
    }
  }
  const carriesName = ["identity","matchup","tough-legend","nemesis","timeline"].includes(c.id) && !/^\d+$/.test(c.value);
  const valueClass = carriesName ? " fit-name" : String(c.value).length > 9 ? " long-value" : "";
  const chartFirst=["timeline","calendar","streak"].includes(c.id);
  const visual=c.visual?'<div class="story-visual">'+c.visual+'</div>':"";
  return '<header class="chapter-prompt"><p class="story-kicker">'+esc(c.kicker)+'</p><h2 id="chapter-title">'+esc(c.title)+'</h2></header>'+
    '<div class="chapter-result'+(art?' with-art':'')+(chartFirst?' chart-first':'')+'">'+
    (art?'<img alt="" src="'+esc(art.src)+'" style="object-position:50% '+(100*(art.focusY ?? .35))+'%">':"")+
    (chartFirst?visual:"")+(c.id==="nemesis"?'<div class="duel-player"><b class="fit-name">'+esc(profile.name)+'</b><span>vs.</span></div>':"")+
    '<div class="result-text"><strong class="result-value'+valueClass+'">'+esc(c.value)+'</strong>'+
    '<span>'+esc(c.unit)+'</span></div>'+(c.field||"")+'</div>'+
    '<div class="chapter-copy">'+(chartFirst?"":visual)+'<p class="story-context">'+esc(c.context)+'</p></div>';
}
function closingPortrait(s,titleId="chapter-title"){
  const bands=["W","L","D"].filter(r=>s.scorecard[r]>0).map(r=>'<i data-result="'+r+'" style="flex:'+s.scorecard[r]+'"></i>').join("");
  const emblem=s.emblem?'<img class="rank-emblem" alt="" src="'+s.emblem+'">':"";
  const tags=s.tags.map(t=>'<li>'+esc(t.label)+'</li>').join("");
  return storyPortrait(s.illustration,s.legend?'<span>'+esc(s.legendLabel)+'</span><b class="fit-name">'+esc(s.legend)+'</b>':'',profile.year)+'<div class="chapter-copy closer-copy"><div class="closing-honors">'+
    '<div class="closing-title"><p class="story-kicker">Season title</p><h2 id="'+titleId+'">'+esc(s.title)+'</h2></div>'+
    '<div class="closing-rank">'+emblem+'<strong>'+esc(s.rank)+'</strong></div></div>'+
    '<div class="portrait-score">'+(s.hasRate?'<span class="portrait-rate">'+esc(s.rate)+'</span><b>win rate</b>':"")+
    '<span class="portrait-wld">'+esc(s.scoreLabel)+'</span></div>'+
    (s.hasRate?'<div class="score-breakdown"><div class="segments" aria-hidden="true">'+bands+'</div></div><p class="portrait-source">'+esc(s.sourceLabel)+'</p>':"")+
    '<dl class="finish-lines"><div><dt>Best RQ / RC finish</dt><dd><b>'+esc(s.majorValue)+'</b> '+esc(s.majorLabel)+'</dd></div></dl>'+
    (tags?'<ul class="season-tags" aria-label="Season tags">'+tags+'</ul>':"")+'</div>';
}
// Measure the actual glyphs, including fallback fonts and letter spacing, in their final layout.
function fitNames(root) {
  if (!root) return;
  const labels = root.querySelectorAll(".fit-name");
  if (!labels.length) return;
  for (const label of labels) label.style.removeProperty("font-size");
  const range = document.createRange();
  const oversized = [];
  for (const label of labels) {
    const width = label.getBoundingClientRect().width;
    if (!width) continue;
    range.selectNodeContents(label);
    const ink = range.getBoundingClientRect().width;
    if (ink <= width) continue;
    const base = parseFloat(getComputedStyle(label).fontSize);
    oversized.push({label, width, base, size:base*width/ink});
  }
  for (const {label,size} of oversized) label.style.fontSize = size+"px";
  // Correct subpixel font metrics together, with one layout read per pass.
  const corrections=[];
  for (const {label,width,size} of oversized) {
    range.selectNodeContents(label);
    const ink=range.getBoundingClientRect().width;
    if (ink>width && ink>0) corrections.push([label,size*(width-.25)/ink]);
  }
  for (const [label,size] of corrections) label.style.fontSize=size+"px";
}
const storyStage=$("stage");
const sceneCache=new Map();
let activeScene, deckWidth=0, destination=null, scrolling=false, touching=false;
let route=[], stops=[], scrollTimer=0, prepGeneration=0;

function resetStoryDeck() {
  clearTimeout(scrollTimer);
  prepGeneration++;
  destination=null;
  scrolling=touching=false;
  sceneSizeObserver.disconnect();
  activeScene=null;
  sceneCache.clear();
  route=cards.map((_,i)=>i);
  stops=[];
  const fragment=document.createDocumentFragment();
  for (const i of route) {
    // The marker stays in document flow when its card sticks underneath the next one.
    const stop=document.createElement("span");
    stop.className="story-stop";
    stop.setAttribute("aria-hidden","true");
    stops.push(stop);
    fragment.append(stop,chapterScene(i));
  }
  storyStage.replaceChildren(fragment);
  storyStage.scrollTo({left:0,behavior:"instant"});
}
function chapterScene(index) {
  if (sceneCache.has(index)) return sceneCache.get(index);
  const c=cards[index];
  const special=c.id==="final";
  const isPortrait=c.id==="opening"||special;
  const scene=document.createElement("div");
  const template=document.createElement("template");
  scene.className="chapter-scene";
  const themes={calendar:1,home:1,identity:3,timeline:3,matchup:3,"tough-legend":2,nemesis:2,streak:2,regional:2,finish:2};
  scene.dataset.palette=String(themes[c.id] || 0);
  scene.dataset.chapter=c.id;

  if (isPortrait) {
    const summary=portraitSummary(profile);
    template.innerHTML=special?closingPortrait(summary):openingPortrait(c,summary);
  } else {
    template.innerHTML=metricChapter(c);
    if (c.id === "identity") {
      const rows = template.content.querySelectorAll(".story-leaders li");
      rows.forEach((row,index) => {
        row.style.setProperty("--frequency", (100 * profile.legends[index].length / profile.legends[0].length) + "%");
      });
    }
  }
  for (const img of template.content.querySelectorAll("img[src]")) {
    img.dataset.src=img.getAttribute("src");
    img.removeAttribute("src");
    img.decoding="async";
  }
  scene.append(template.content);
  scene.querySelectorAll(".chapter-portrait figcaption b, .story-leaders b, .story-timeline b").forEach(label => label.classList.add("fit-name"));
  if (c.id === "opening") scene.querySelector("#chapter-title").classList.add("fit-name");
  const title=scene.querySelector("#chapter-title");
  title.removeAttribute("id");
  title.dataset.storyTitle="";
  prepareReveals(scene,c.id);
  let words=0;
  const text=document.createTreeWalker(scene,NodeFilter.SHOW_TEXT);
  while (text.nextNode()) words+=text.currentNode.data.match(/\S+/g)?.length || 0;
  scene.dataset.duration=Math.max(6500,Math.min(15500,3300+words*235));
  scene.inert=true;
  scene.setAttribute("aria-hidden","true");
  sceneCache.set(index,scene);
  return scene;
}
// Set the timings once. The result is also the static, fully readable card in reduced motion.
function prepareReveals(scene,id) {
  scene.dataset.reveal="queued";
  function cue(selector,delay,step=0,motion="rise") {
    scene.querySelectorAll(selector).forEach((el,i)=>{
      el.dataset.beat=motion;
      el.style.setProperty("--cue",(delay+i*step)+"ms");
    });
  }
  if (id==="opening") {
    cue(".opening-total",340);
    cue(".season-period",1060);
    cue("figcaption > *",1410,140);
  } else if (id==="final") {
    cue(".closing-rank",490,0,"stamp");
    cue(".portrait-score",1010);
    cue(".score-breakdown",1300,0,"sweep");
    cue(".portrait-source",1520);
    cue(".finish-lines, .season-tags",1860,280);
  } else {
    const buildsToResult=["timeline","calendar","streak"].includes(id);
    cue(".result-value",buildsToResult?1650:320,0,id==="finish" || id==="regional"?"stamp":"rise");
    cue(".result-text > span",buildsToResult?1980:730);
    cue(".story-leaders li",1020,210,"slide");
    cue(".story-timeline li",230,300,"slide");
    cue(".story-run > span",230,145,"stamp");
    cue(".story-bar i",190,88,"grow");
    cue(".story-bar b",300,88);
    cue(".meeting-strip p",940);
    cue(".meeting-strip li",1140,165,"slide");
    cue(".field-track",930,0,"sweep");
    cue(".field-limits",1090);
    cue(".tie-roster p, .tie-roster li, .tie-roster small",930,180);
    cue(".story-splits > span",1260,190);
    cue(".story-context",2250);
  }
}
function setRoute(from,to) {
  const lower=Math.min(from,to), upper=Math.max(from,to);
  route=[];
  for (const [i,scene] of sceneCache) {
    const skipped=i>lower && i<upper;
    stops[i].hidden=scene.hidden=skipped;
    if (!skipped) route.push(i);
  }
}
function readyScene(index) {
  const scene=sceneCache.get(index);
  if (!scene || scene.hasAttribute("data-near")) return;
  scene.setAttribute("data-built","");
  scene.setAttribute("data-near","");
  sceneSizeObserver.observe(scene);
  for (const img of scene.querySelectorAll("img[data-src]")) {
    img.src=img.dataset.src;
    delete img.dataset.src;
    img.decode().catch(()=>{});
  }
}
function prepareDeck() {
  const generation=++prepGeneration;
  const idle=callback=>window.requestIdleCallback ? requestIdleCallback(callback,{timeout:180}) : setTimeout(callback,32);
  const order=[...sceneCache.keys()].sort((a,b)=>Math.abs(a-chapter)-Math.abs(b-chapter));
  function prepare() {
    if (generation!==prepGeneration || destination!==null || scrolling || touching || !$("story-dialog").open) return;
    for (const [i,scene] of sceneCache) {
      if (i!==chapter && scene.dataset.reveal==="paused") scene.dataset.reveal="read";
      if (Math.abs(i-chapter)>1 && scene.hasAttribute("data-near")) {
        scene.removeAttribute("data-near");
        sceneSizeObserver.unobserve(scene);
      }
    }
    while (order.length) {
      const i=order.shift(), scene=sceneCache.get(i);
      if (Math.abs(i-chapter)<=1 && !scene.hasAttribute("data-near")) readyScene(i);
      else if (!scene.hasAttribute("data-built")) scene.setAttribute("data-built","");
      else continue;
      // Give the browser a frame to lay out this card before preparing another.
      if (order.length) requestAnimationFrame(()=>idle(prepare));
      break;
    }
  }
  idle(prepare);
}
function selectChapter(index) {
  if (activeScene) {
    if (activeScene.dataset.reveal==="playing") activeScene.dataset.reveal="paused";
    activeScene.inert=true;
    activeScene.setAttribute("aria-hidden","true");
    activeScene.querySelector("[data-story-title]").removeAttribute("id");
  }
  chapter=index;
  readyScene(index);
  activeScene=sceneCache.get(index);
  activeScene.inert=false;
  activeScene.removeAttribute("aria-hidden");
  activeScene.querySelector("[data-story-title]").id="chapter-title";
  for (let i=0;i<cards.length;i++) {
    const button=$("progress").children[i];
    if (i===index) button.setAttribute("aria-current","step");
    else button.removeAttribute("aria-current");
    button.toggleAttribute("data-read",i<index);
  }
  startStoryScene(activeScene);
}
function alignDeck() {
  clearTimeout(scrollTimer);
  destination=null;
  scrolling=false;
  if (!activeScene) return;
  if (route.length!==cards.length) setRoute(chapter,chapter);
  storyStage.scrollTo({left:chapter*deckWidth,behavior:"instant"});
  prepareDeck();
  syncStoryPlayback();
}
function showChapter(index) {
  if (!cards[index]) return;
  const from=chapter;
  if (!activeScene || !deckWidth || !shouldAnimateTurn() || index===from) {
    selectChapter(index);
    alignDeck();
    return;
  }
  let source=route.indexOf(from), target=route.indexOf(index);
  if (target<0 || Math.abs(target-source)>1) {
    // A jump across several chapters still travels just one card width.
    setRoute(from,index);
    source=route.indexOf(from);
    target=route.indexOf(index);
    storyStage.scrollTo({left:source*deckWidth,behavior:"instant"});
  }
  destination=index;
  selectChapter(index);
  const left=target*deckWidth;
  if (Math.abs(storyStage.scrollLeft-left)<1) alignDeck();
  else storyStage.scrollTo({left,behavior:"smooth"});
  syncStoryPlayback();
}
function shouldAnimateTurn() {
  return $("story-dialog").open && !motionPreference.matches && !document.hidden;
}
function settleDeck() {
  if (!activeScene || !deckWidth || !$("story-dialog").open || touching) return;
  const left=storyStage.scrollLeft;
  const slot=Math.round(left/deckWidth);
  const index=route[slot];
  if (index===undefined || Math.abs(left-slot*deckWidth)>2 || (destination!==null && index!==destination)) return;
  destination=null;
  scrolling=false;
  if (index!==chapter) selectChapter(index);
  if (route.length!==cards.length) alignDeck();
  else prepareDeck();
  syncStoryPlayback();
}
if ("onscrollend" in storyStage) storyStage.addEventListener("scrollend",settleDeck);
else {
  storyStage.addEventListener("scroll",()=>{
    if (!scrolling) { scrolling=true; syncStoryPlayback(); }
    clearTimeout(scrollTimer);
    scrollTimer=setTimeout(settleDeck,120);
  },{passive:true});
}
storyStage.addEventListener("wheel",event=>{
  if (event.deltaX || event.shiftKey) {
    destination=null;
    readyScene(chapter-1);
    readyScene(chapter+1);
  }
},{passive:true});
function detail(label,title,html){
  $("detail-label").textContent=label;
  $("detail-title").textContent=title;
  $("detail-content").innerHTML=html;
  $("detail-dialog").showModal();
}
// Capture only the share card. The tournament archive and the story controls stay outside the capture document.
let captureLibrary;
function loadCaptureLibrary(){
  if (window.html2canvas) return Promise.resolve();
  if (!captureLibrary) captureLibrary=new Promise((resolve,reject)=>{
    const script=document.createElement("script");
    script.src=$("capture-library").dataset.src;
    script.onload=resolve;
    script.onerror=()=>{script.remove();captureLibrary=null;reject(new Error("Could not load PNG renderer"));};
    document.head.append(script);
  });
  return captureLibrary;
}
async function exportCard() {
  const button = $("share");
  if (button.disabled) return;
  const player = profile;
  const source = $("season-card");
  const width = source.getBoundingClientRect().width;
  const capture = document.createElement("iframe");
  capture.setAttribute("aria-hidden", "true");
  capture.tabIndex = -1;
  capture.className = "capture-frame";
  capture.width = Math.ceil(width);
  capture.height = Math.ceil(width * 16 / 9);
  button.disabled = true;
  button.textContent = "Creating PNG…";
  try {
    await loadCaptureLibrary();
    document.body.append(capture);
    const doc = capture.contentDocument;
    for (const style of document.querySelectorAll("head style")) doc.head.append(style.cloneNode(true));
    doc.documentElement.style.fontSize = getComputedStyle(document.documentElement).fontSize;
    const card = doc.importNode(source, true);
    card.style.width = width + "px";
    doc.body.append(card);
    await Promise.all([...card.querySelectorAll("img")].map(image => image.decode()));
    card.getBoundingClientRect();
    await doc.fonts.ready;

    // Draw from the original print at export resolution. The DOM renderer doesn't implement object-fit.
    const scale = 1080 / width;
    for (const image of card.querySelectorAll("img")) {
      const css = doc.defaultView.getComputedStyle(image);
      const box = image.getBoundingClientRect();
      const crop = doc.createElement("canvas");
      crop.width = Math.max(1, Math.round(box.width * scale));
      crop.height = Math.max(1, Math.round(box.height * scale));
      const fit = css.objectFit === "contain" ? Math.min : Math.max;
      const zoom = fit(crop.width / image.naturalWidth, crop.height / image.naturalHeight);
      const drawWidth = image.naturalWidth * zoom, drawHeight = image.naturalHeight * zoom;
      const [x, y] = css.objectPosition.split(" ").map(percent => parseFloat(percent) / 100);
      crop.getContext("2d").drawImage(image, (crop.width - drawWidth) * x, (crop.height - drawHeight) * y, drawWidth, drawHeight);
      crop.className = image.className;
      Object.assign(crop.style, {
        display: "block", position: css.position, inset: css.inset,
        width: box.width + "px", height: box.height + "px", zIndex: "0"
      });
      image.replaceWith(crop);
    }
    const canvas = doc.createElement("canvas");
    canvas.width = 1080;
    canvas.height = 1920;
    await html2canvas(card.querySelector(".reel"), {
      canvas, scale, backgroundColor: null, logging: false
    });
    const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
    if (!blob) throw new Error("PNG encoding failed");
    const link = document.createElement("a");
    const url = URL.createObjectURL(blob);
    link.href = url;
    link.download = player.name.replace(/[^\p{L}\p{N}]+/gu, "-") + "-Wrapped-" + player.year + (player.premierOnly ? "-Premier" : "") + ".png";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    $("announce").textContent = "Season card downloaded.";
  } catch (error) {
    console.error("Season card export failed", error);
    $("announce").textContent = "Could not create the PNG. Try downloading it again.";
  } finally {
    capture.remove();
    button.disabled = false;
    button.textContent = "Download PNG";
  }
}
$("brand-home").onclick=e=>{e.preventDefault();landing();};
$("back-home").onclick=landing;
$("season-scope").onchange=()=>switchProfile(profile.key,$("season-scope").value,$("story-dialog").open);
$("collection").onclick=e=>{
  const target=e.target.closest("[data-stat]");if(!target)return;
  const c=chapters[Number(target.dataset.stat)];
  detail(c.name,c.title,"<p>"+esc(c.summary)+'</p><div class="stat-grid">'+stats(c.values)+'</div>'+c.details);
};
$("progress").onclick=e=>{const b=e.target.closest("button");if(b)showChapter(Number(b.dataset.index));};

$("story-tab").onclick=()=>setView(false);
$("close-story").onclick=()=>setView(true);
$("story-dialog").addEventListener("cancel",alignDeck);
$("story-dialog").addEventListener("click", event => {
  if (!event.composedPath().includes(storyFrame)) setView(true);
});
$("story-dialog").addEventListener("close", () => {
  if (!$("story-dialog").open && profile) {
    showStats();
    $("story-tab").focus({preventScroll:true});
  }
  syncStoryPlayback();
});

$("files").onchange=uploadFiles;
$("generate").onclick=generateProfile;
$("copy-season").onclick=e=>{
  const b=e.currentTarget;
  if(navigator.clipboard)navigator.clipboard.writeText(location.href).then(()=>b.textContent="Link copied",()=>window.prompt("Copy your season link",location.href));
  else window.prompt("Copy your season link",location.href);
};
$("share").onclick=exportCard;

const reel=$("stage").closest(".reel");
// The segmented progress bar is the chapter clock. Pausing it preserves the exact position.
const motionPreference = matchMedia("(prefers-reduced-motion: reduce)");
let manualPause = motionPreference.matches;
let storyInView = false;
let storyFinished = false;
let chapterClock;

function syncStoryPlayback() {
  const button = $("story-playback");
  const mode = storyFinished ? "Replay" : manualPause ? "Play" : "Pause";
  button.dataset.mode = mode.toLowerCase();
  button.setAttribute("aria-label", mode + " season story");
  button.title = mode;
  $("stage").setAttribute("aria-live", manualPause ? "polite" : "off");
  const visible=$("story-dialog").open && !document.hidden;
  const dragging = touching || (scrolling && destination===null);
  const running = !manualPause && !storyFinished && !dragging && storyInView && visible && !document.querySelector("dialog[open]:not(#story-dialog)");
  storyStage.toggleAttribute("data-manual",manualPause);
  if (activeScene && activeScene.dataset.reveal!=="read") {
    activeScene.dataset.reveal=motionPreference.matches?"read":running?"playing":"paused";
  }
  if (chapterClock && chapterClock.playState!=="finished") {
    if (running && chapterClock.playState==="paused") chapterClock.play();
    if (!running && chapterClock.playState!=="paused") chapterClock.pause();
  }
}

function startStoryScene(scene) {
  if (chapterClock) {
    chapterClock.onfinish = null;
    chapterClock.cancel();
  }
  storyFinished = false;
  // Revisited chapters and manual navigation open directly on the complete composition.
  const firstView=scene.dataset.reveal==="queued" || !scene.hasAttribute("data-reveal");
  scene.dataset.reveal=manualPause || !firstView?"read":"paused";
  const fill = $("progress").children[chapter].firstElementChild;
  chapterClock = fill.animate([{transform:"scaleX(0)"},{transform:"scaleX(1)"}],
    {duration:Number(scene.dataset.duration),fill:"both",easing:"linear"});
  chapterClock.onfinish = () => {
    if (chapter + 1 < cards.length) showChapter(chapter + 1);
    else { storyFinished = true; syncStoryPlayback(); }
  };

  syncStoryPlayback();
}

$("story-playback").onclick = () => {
  if (storyFinished) {
    manualPause=false;
    for (const scene of sceneCache.values()) scene.dataset.reveal="queued";
    // Leave the finished card visible until the first card has slid over it.
    activeScene.removeAttribute("data-reveal");
    showChapter(0);
  }
  else {
    manualPause = !manualPause;
    syncStoryPlayback();
  }
};
motionPreference.addEventListener("change", () => {
  manualPause = motionPreference.matches;
  if (manualPause) alignDeck();
  syncStoryPlayback();
});
new IntersectionObserver(([entry]) => {
  storyInView = entry.isIntersecting && entry.intersectionRatio >= .35;
  syncStoryPlayback();
},{threshold:[0,.35]}).observe(reel);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) alignDeck();
  syncStoryPlayback();
});
const playbackObserver = new MutationObserver(syncStoryPlayback);
for (const dialog of document.querySelectorAll("dialog")) playbackObserver.observe(dialog,{attributes:true,attributeFilter:["open"]});

const storyFrame=reel.closest(".story-frame");
// ResizeObserver runs after layout and before paint, including the first frame of a new chapter.
const measuredScenes=new WeakMap();
const sceneSizeObserver=new ResizeObserver(entries=>{
  for (const {target,contentRect:{width,height}} of entries) {
    const last=measuredScenes.get(target);
    if (!width || (last?.width===width && last.height===height)) continue;
    fitNames(target);
    measuredScenes.set(target,{width,height});
  }
});
function sizeStoryFrame([{contentRect:{width,height}}]) {
  if (!width) return;
  // Keep the chapter layout intact on short landscape screens; scale its entire frame.
  const layoutWidth=Math.max(320,width);
  const scale=width/layoutWidth;
  reel.style.width=layoutWidth+"px";
  reel.style.height=(height/scale)+"px";
  reel.style.transform=scale===1?"none":"scale("+scale+")";
}
new ResizeObserver(sizeStoryFrame).observe(storyFrame);
new ResizeObserver(([entry])=>{
  const width=entry.contentRect.width;
  if (width && width!==deckWidth) {
    deckWidth=width;
    alignDeck();
  }
}).observe(storyStage);
new ResizeObserver(() => fitNames($("season-card"))).observe($("season-card"));
document.fonts.addEventListener("loadingdone", () => {
  fitNames($("season-card"));
  for (const scene of sceneCache.values()) {
    measuredScenes.delete(scene);
    if (scene.hasAttribute("data-near") && !scene.hidden && $("story-dialog").open) fitNames(scene);
  }
});
function isStoryControl(target){
  return Boolean(target.closest("a, button, input, select, textarea, summary, [role=button]"));
}
function turnAt(clientX){
  const bounds=reel.getBoundingClientRect();
  showChapter(chapter+(clientX<bounds.left+bounds.width/2?-1:1));
}
reel.addEventListener("click",event=>{
  if(!isStoryControl(event.target) && !window.getSelection()?.toString())turnAt(event.clientX);
});
// The scroller follows the finger and snaps natively. A stationary tap produces
// the same click as a mouse. The browser suppresses that click after a drag.
storyStage.addEventListener("touchstart",()=>{
  touching=true;
  destination=null;
  readyScene(chapter-1);
  readyScene(chapter+1);
  syncStoryPlayback();
},{passive:true});
function releaseTouch() {
  touching=false;
  if (deckWidth) scrolling=Math.abs(storyStage.scrollLeft-route.indexOf(chapter)*deckWidth)>2;
  settleDeck();
  syncStoryPlayback();
}
storyStage.addEventListener("touchend",releaseTouch,{passive:true});
storyStage.addEventListener("touchcancel",releaseTouch,{passive:true});
document.addEventListener("keydown",event=>{
  if(!$("story-dialog").open||document.querySelector("dialog[open]:not(#story-dialog)")||
     event.altKey||["INPUT","SELECT","TEXTAREA"].includes(event.target.tagName)||event.target.isContentEditable)return;
  if(event.ctrlKey||event.metaKey){
    if(event.key.toLowerCase()==="a")event.preventDefault();
    return;
  }
  const delta={ArrowLeft:-1,ArrowRight:1}[event.key];
  if(delta){event.preventDefault();showChapter(chapter+delta);}
});
installFinder();
updatePlayers();
const initialParams=new URLSearchParams(location.search);
if(initialParams.has("archive")){
  $("search-dialog").showModal();
  openArchive(initialParams.get("archive")).finally(()=>{if(!$("story-dialog").open)initializeLanding();});
} else {
  const sample=examples.find(p=>p.key===initialParams.get("player"));
  if (sample?.url) {
    const requestedUrl=location.href;
    fetch(sample.url).then(response=>{
      if (!response.ok) throw Error("Season unavailable");
      return response.json();
    }).then(data=>{
      Object.assign(sample,data);
      if (location.href===requestedUrl && !$("search-dialog").open) switchProfile(sample.key);
    }).catch(()=>{initializeLanding();$("announce").textContent="The season could not be opened. Search for the player to try again.";});
  } else if (sample) switchProfile(sample.key);
  else initializeLanding();
}
