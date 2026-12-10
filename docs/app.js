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

const cardLibrary = JSON.parse(document.getElementById("visual-assets").textContent);
const calendarMonth = new Intl.DateTimeFormat("en", {month:"short", timeZone:"UTC"});

function monthlyCounts(p) {
  const values = Array(12).fill(0);
  for (const e of p.events) values[Number(e.date.slice(5,7))-1]++;
  return values;
}

function seasonCalendar(p) {
  const bins = monthlyCounts(p), max = Math.max(...bins,1);
  return '<figure class="calendar-plot"><figcaption>Tournaments by month</figcaption><div class="months">'+bins.map((n,i)=>{
    const label = calendarMonth.format(Date.UTC(2020,i,1));
    return '<div class="month"><span>'+n+'</span><div class="month-track"><i style="height:'+Math.round(100*n/max)+'%"></i></div><b>'+label+'</b></div>';
  }).join("")+'</div></figure>';
}

function resultStrip(items) {
  const counts=count(items), n=items.filter(isPlayed).length;
  if (!n) return "";
  return '<figure class="result-strip"><figcaption>Your match results</figcaption><div class="segments" aria-hidden="true">'+
    ["W","L","D"].filter(key=>counts[key]).map(key=>'<i data-result="'+key+'" style="flex:'+counts[key]+'"></i>').join("")+
    '</div><div class="key">'+["W","L","D"].map(key=>'<span><i data-result="'+key+'"></i>'+pluralCount(counts[key],{W:"win",L:"loss",D:"draw"}[key],{W:"wins",L:"losses",D:"draws"}[key])+'</span>').join("")+'</div></figure>';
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
  if(deciding.length) add("distance","Three-game matches","When it came down to game three",outOf(count(deciding).W,deciding.length),"won in three games",
    "You won "+pluralCount(count(deciding).W,"match","matches")+" 2–1 and lost "+fmt(count(deciding).L)+" by the same score.",[[deciding.length,noun(deciding.length,"three-game match","three-game matches")],[p.scores.length,noun(p.scores.length,"match","matches")+" with a score"]],
    resultStrip(deciding),"green");

  const ranked=p.events.filter(e=>positive(e.field)&&positive(e.place)&&e.place<=e.field);
  if(ranked.length){
    const crowd=[...ranked].sort((a,b)=>b.field-a.field||a.place-b.place)[0];
    add("field-size","Largest field","Your biggest tournament",fmt(crowd.field),noun(crowd.field,"player")+" in the field",
      "You finished #"+fmt(crowd.place)+" out of "+fmt(crowd.field)+" at "+crowd.title+". This compares tournaments that list both your place and the field size.",
      [["#"+fmt(crowd.place),"your finish"],["Top "+pct(crowd.place/crowd.field),"of the field"]],
      table(["Tournament","Field size","Finish"],[...ranked].sort((a,b)=>b.field-a.field).slice(0,5).map(e=>[e.title,e.field,"#"+fmt(e.place)])),"blue");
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
    add("climb","Swiss standings","Your biggest climb in Swiss","+"+fmt(c.delta),noun(c.delta,"place")+" gained in one round","You climbed from #"+fmt(c.from.rank)+" to #"+fmt(c.to.rank)+" at "+c.event.title+".",
      [["#"+fmt(c.from.rank),"after round "+c.from.round],["#"+fmt(c.to.rank),"after round "+c.to.round]],
      swissPositions(c.event,c.to.phase)+table(["Tournament","Round","From","To"],climbs.slice(0,5).map(x=>[x.event.title,x.to.round,"#"+fmt(x.from.rank),"#"+fmt(x.to.rank)])),"pink");
  }

  const quarters=groups(p.events,e=>Math.ceil(Number(e.date.slice(5,7))/3)).sort((a,b)=>a.value-b.value);
  if(quarters.length>1){
    const active=[...quarters].sort((a,b)=>b.length-a.length||a.value-b.value)[0];
    const periods=["Jan–Mar","Apr–Jun","Jul–Sep","Oct–Dec"];
    const busiest=quarters.filter(q=>q.length===active.length).map(q=>periods[q.value-1]);
    add("quarters","Season by quarter","Your busiest stretch of the year",active.length,noun(active.length,"tournament")+" in "+periods[active.value-1],
      busiest.length===1?"You played most often in "+busiest[0]+".":englishList.format(busiest)+" tied with "+pluralCount(active.length,"tournament")+" each.",[],
      table(["Months","Tournaments","Published W–L–D","With a record"],quarters.map(q=>{const s=sumPublished(q.items);return [periods[q.value-1],q.length,s.events?record(s):null,outOf(s.events,q.length)];})),"lilac");
  }
  const decks=p.events.filter(e=>e.deck);
  add("coverage","Available results","What’s in your season results",outOf(p.roundCoverage,p.events.length),noun(p.events.length,"tournament")+" with round results",
    "Some organizers publish every round. Others share only the final standings.",[[decks.length,noun(decks.length,"tournament")+" with a Legend listed"],[p.published.events,noun(p.published.events,"tournament")+" with a published record"]],
    note("A tournament can count toward your season even when its round results, deck choices or table numbers are missing."),"blue");
}

function legendBackdrop(name, alternate=false) {
  const editions=cardLibrary.backdrops[(name || "").toLowerCase().replace(/[^a-z0-9]/g,"")];
  return (alternate && editions?.alternate) || editions?.standard || null;
}
function backgroundForProfile(p) {
  return legendBackdrop(p.legends[0]?.label,p.honors.championships.length>0);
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

const finderNormalize=value=>String(value??"").normalize("NFKC").trim().toLowerCase();
const hasArchive=!!document.querySelector('meta[name="archive-service"]');
const archiveCachePrefix="riftbound-wrapped:season:v3:";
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
    const ready=fetch(archiveConfig.quick[group],{signal:AbortSignal.timeout(20000)}).then(response=>{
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
    const request=hasArchive?fetch("/api/tournaments",{signal:AbortSignal.timeout(20000)}).then(r=>{if(!r.ok)throw Error();return r.json();}):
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
function offerRetry(message,retry){
  $("lookup-status").textContent=message;
  const button=$("lookup-retry");
  button.hidden=false;
  button.onclick=()=>{button.hidden=true;retry();};
}
function cancelLookup(){
  $("lookup-retry").hidden=true;
  $("lookup-retry").onclick=null;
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
    const saved=!hasArchive || append?[]:cachedMatches(q,year,event);
    if(!append)list.innerHTML=local.join("")+saved.join("");
    offerRetry(saved.length?"The tournament list is unavailable. You can reopen a saved season below.":
      "The tournament list couldn’t load. Check your connection and try again.",()=>searchArchive(Boolean(append)));
  }
}
async function openArchive(key,openStory=true){
  cancelLookup();
  const generation=searchGeneration;
  $("lookup-status").textContent="Opening your season…";
  let data, prepared;
  try{
    if(hasArchive){
      const res=await fetch("/api/season?key="+encodeURIComponent(key),{signal:AbortSignal.timeout(20000)});
      if(generation!==searchGeneration)return;
      if(res.status===404){$("lookup-status").textContent="We couldn’t find this season. Search for the player again.";return;}
      if(!res.ok)throw Error();
      data=await res.json();
    }else {
      ({data,profile:prepared}=await prepareSeason(key));
      if(generation!==searchGeneration)return;
      if(!data){$("lookup-status").textContent="We couldn’t find this season. Search for the player again.";return;}
    }
    if(data?.key!==key || !data.refreshedAt || (!data.events?.length && !data.registrations?.length))throw Error();
    try {if(hasArchive)localStorage.setItem(archiveCachePrefix+key,JSON.stringify(data));} catch {}
  }catch{
    try{
      if(!hasArchive)throw Error();
      data=JSON.parse(localStorage.getItem(archiveCachePrefix+key));
      if(data?.key!==key || (!data.events?.length&&!data.registrations?.length) || !data.refreshedAt)throw Error();
      data.stale=true;
    }catch{data=null;}
  }
  if(generation!==searchGeneration)return;
  if(!data){offerRetry("This season couldn’t load. Check your connection and try again.",()=>openArchive(key,openStory));return;}
  if(!data.events.length){
    $("lookup-status").textContent=data.name+" is on the entry list. No tournament results have been published for this player.";
    $("lookup-results").innerHTML='<ul class="source-list">'+data.registrations.map(r=>'<li>'+link(r.title,r.url)+' · '+esc(r.date)+'</li>').join("")+'</ul>';
    return;
  }
  profiles=[...profiles.filter(p=>!p.archive),data];
  if($("search-dialog").open)$("search-dialog").close();
  switchProfile(data.key,undefined,openStory,prepared);
  $("announce").textContent=data.stale?"Showing the season saved on "+data.refreshedAt.slice(0,10)+".":"Season opened for "+data.name+".";
}
function prepareFinderFilters(){
  loadTournamentOptions().then(()=>{
    if($("search-dialog").open){searchYears();setTournamentOptions();}
  }).catch(()=>{});
}
function installFinder(){
  const dialog=$("search-dialog");
  if(!hasArchive){
    const warm=()=>askArchive("warm").catch(()=>{});
    $("entry").addEventListener("focus",warm,{once:true});
  }
  function openFinder(query="",byTournament=false){
    if (byTournament && archiveConfig.quick) firstPagesFor("rosters");
    cancelLookup();
    $("lookup-year").value="";
    $("lookup-event").value="";
    prepareFinderFilters();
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
    searchDelay=setTimeout(searchArchive,120);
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
    $("art-body").innerHTML=note("Card illustrations and Riftbound artwork belong to Riot Games. Season illustrations use the art from the named Riftbound Legend printing. Legend backgrounds are cropped from the published cards in Riot’s gallery. English card printings come from the kshafiei/riftbound-images collection.")+
      '<p>'+link("Riftbound portal artwork","https://playriftbound.com/en-us/")+' · '+link("League of Legends ranked emblems","https://static.developer.riotgames.com/docs/lol/ranked-emblems-latest.zip")+' · '+link("Cinzel","https://fonts.google.com/specimen/Cinzel")+' · '+link("Barlow","https://fonts.google.com/specimen/Barlow")+'</p>'+
      '<p>Map boundaries by '+link("Natural Earth","https://www.naturalearthdata.com/")+' and city coordinates from '+link("GeoNames","https://www.geonames.org/")+' (CC BY 4.0).</p>'+
      '<h3>Community photography</h3><ul class="source-list">'+communityPhotos.map(photo=>
        '<li>'+link(photo.city+" Regional Qualifier",photoPage(photo))+' · '+esc(photo.credit)+' / UVS Games · Riftbound on Flickr</li>').join("")+'</ul>'+
      '<details><summary>Riftbound Legend artwork</summary><ul class="source-list">'+Object.values(cardLibrary.backdrops).flatMap(a=>
        [a.standard,a.alternate].filter(Boolean).map(p=>'<li>'+link(a.name+" · "+p.variant+" · "+p.printing,p.source)+' · '+esc(p.artist)+'</li>')).join("")+'</ul></details>'+
      '<h3>Card printings</h3><ul class="source-list">'+[...cardLibrary.cards,...cardLibrary.overnumbers].map(a=>'<li>'+link(a.name+" · "+a.code,a.source)+'</li>').join("")+'</ul>';
    $("art-dialog").showModal();
  });
}


"use strict";

const editorialMonth = new Intl.DateTimeFormat("en-US",{month:"long",timeZone:"UTC"});

const communityPhotos=[
  {city:"Singapore",credit:"Justin Ng",id:"55513220173",image:"55513220173_5358b4412d_z",alt:"A player raises the golden Riftbound trophy on stage in Singapore."},
  {city:"Utrecht",credit:'Thomas "Xander" Mohamed Robleh',id:"55332187380",image:"55332187380_9c152e3b59_z",alt:"Players gather around cards spread across a playmat in Utrecht."},
  {city:"Los Angeles",credit:"Melissa Libertelli",id:"55554592186",image:"55554592186_0097e5268d_z",alt:"A player considers the cards in their hand during a match in Los Angeles."}
];
const photoPage=photo=>"https://www.flickr.com/photos/riftbound/"+photo.id+"/";

function tierZeroKind(event) {
  const category=String(event.category || "").trim();
  if (/\bpre[\s-]*(?:regional|rq|rc|showdown)|\bside[\s-]*event|\blast[\s-]*chance|\b(?:lcq|trial)\b/i.test([category,event.title].join(" ")))return null;
  const match=category?/^(?:regional qualifier|regional championship|rq|rc|(?:riftbound )?showdown(?: series)?)$/i.exec(category):
    /\b(?:regional qualifier|regional championship|rq|rc|showdown)\b/i.exec(event.title);
  if(!match)return null;
  if(/showdown/i.test(match[0]))return "Showdown";
  return /championship|^rc$/i.test(match[0])?"RC":"RQ";
}

function tournamentTier(event) {
  const major=tierZeroKind(event),category=event.category?.trim(),type=category || event.title;
  if(major==="RC")return ["championship","Regional Championship"];
  if(major==="RQ")return ["qualifier","Regional Qualifier"];
  if(major==="Showdown")return ["circuit",category || "Showdown"];
  if(/world championship/i.test(type)) return ["championship",category || "World Championship"];
  if(/summoner skirmish/i.test(type)) return ["skirmish","Summoner Skirmish"];
  if(/nexus night/i.test(type)) return ["local",category || "Nexus Night"];
  if(/local event/i.test(type)) return ["local",category || "Local event"];
  if(event.premier || /pre[- ]regional|showdown|(?:circuit|invitational) final|(?:national|major|regional) open|national major|invitational qualifier/i.test(type)) {
    return ["circuit",category || "Circuit event"];
  }
  return ["other",category || "Tournament"];
}

function editorialEventRows(events, detail = () => "") {
  return '<ul class="story-source-rows">'+events.map(e=>{
    const qualifier=[e.date,e.source || "Tournament file",e.format].filter(Boolean).join(" · ");
    return "<li>"+link(e.title,e.url)+"<small>"+esc(qualifier)+"</small>"+esc(detail(e))+
      (e.premierUrl && e.premierUrl!==e.roundUrl?" · "+link("Tournament results",e.premierUrl):"")+
      (e.roundUrl?" · "+link("Round results",e.roundUrl):e.roundSource?" · "+esc(e.roundSource):"")+"</li>";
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
  const columns=Math.ceil(rows.length/Math.ceil(rows.length/9));
  return '<div class="story-run"'+(rows.length>9?' data-long':'')+' style="--columns:'+columns+'">'+rows.map((m,i)=>{
    const heat=(i+1)/rows.length;
    return '<span style="--heat:'+heat+';--win:'+i+';--ember:'+Math.round(12+24*heat)+';--flicker:'+Math.round(1490-590*heat)+'ms;--wind:'+(i%2?-1:1)+'" title="'+esc(roundName(m))+'"><i class="fire-plume" aria-hidden="true"><i class="fire-embers"></i></i>'+esc(m.result)+'<small>R'+fmt(m.round)+'</small></span>';
  }).join("")+'</div>';
}
function meetingStrip(matches) {
  const shown=matches.slice(-5);
  const label=(shown.length<matches.length?"Your last 5 matches":shown.length===1?"Your match":"Your matches");
  return '<div class="meeting-strip"><p>'+label+'</p><ol>'+shown.map(m=>
    '<li data-outcome="'+esc(m.result)+'"><b>'+esc(outcomes[m.result])+'</b><small>'+esc(roundName(m))+'</small></li>'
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
const rankRows=(list,render)=>'<ol class="story-leaders">'+list.map((row,i)=>{
  const rank=list.findIndex(r=>r.score===row.score)+1;
  return '<li><span class="place">#'+rank+'</span><b>'+esc(render(row))+'</b><small>'+esc(row.score)+'</small></li>';
}).join("")+"</ol>";
const evidenceHeading=(label)=>"<h3>"+esc(label)+"</h3>";
const topMatchesMethod="We count individual matches you played. Byes, intentional draws and team results don’t count.";
const legendMethod="Each tournament that lists your Legend counts once. We use the full Legend name and list tied Legends alphabetically.";
const knownDeckEvidence=(events)=>editorialEventRows(events,e=>e.deck?.name || "No Legend listed");
function legendCoverage(known,total) {
  if (!known) return "Your tournament results don’t list a Legend.";
  if (known===total) return total===1?"Your tournament result lists your Legend.":"All "+fmt(total)+" tournaments list your Legend.";
  return "Your Legend appears in "+outOf(known,total)+" tournament results.";
}
const finishText=e=>"#"+fmt(e.place)+(e.field && e.place<=e.field?" of "+fmt(e.field):"");

function mostPlayedStory(p,known) {
  if(!known.length)return null;
  const lead=p.legends[0],ties=p.legends.filter(g=>g.length===lead.length);
  const five=p.legends.slice(0,5).map(g=>({...g,score:g.length}));
  const extra=p.legends.slice(5).filter(g=>g.length===five.at(-1).score).length;
  return {id:"identity",kicker:"Your Legend pool",title:ties.length>1?"A tie for your most-played Legend":"Your most-played Legend",
    value:shortLegend(lead.label),unit:"your pick at "+pluralCount(lead.length,"tournament"),
    context:(ties.length>1?"Tied with "+(ties.length<=3?englishList.format(ties.slice(1).map(g=>shortLegend(g.label))):pluralCount(ties.length-1,"other Legend"))+". ":"")+
      legendCoverage(known.length,p.events.length)+(extra?" "+pluralCount(extra,"more Legend")+" tied for the last spot shown.":""),
    visual:rankRows(five,g=>shortLegend(g.label)),method:legendMethod+" The card shows up to five Legends.",
    evidence:()=>rankRows(p.legends.map(g=>({...g,score:g.length})),g=>g.label)+knownDeckEvidence(p.events)};
}

// Each row describes observations on real dates. Two Legends on the same day
// have no documented ordering and remain an unordered observation.
function legendDuel(p,outcome) {
  const wins=outcome==="W", metric=wins?"win rate":"loss rate";
  const rows=p.rivalLegends.map(group=>({...group,total:count(group.items)[outcome]}))
    .filter(row=>row.length>=3 && row.total>=2 && row.total*3>=row.length*2)
    .sort((a,b)=>b.total*a.length-a.total*b.length || b.length-a.length || a.label.localeCompare(b.label,"en"));
  if(!rows.length)return null;
  const leader=rows[0],ratio=leader.total/leader.length;
  const ties=rows.filter(row=>row!==leader && row.total===leader.total && row.length===leader.length);
  const names=ties.slice(0,3).map(row=>shortLegend(row.label));
  if(ties.length>3)names.push(pluralCount(ties.length-3,"other Legend"));
  const first=leader.items.find(m=>m.result===outcome);
  const caption=names.length?"Tied with "+englishList.format(names)+".":"First "+(wins?"win":"loss")+" at "+briefEvent(first.event)+".";
  return {id:wins?"matchup":"tough-legend",artLegend:leader.label,kicker:"Across the table",
    title:wins?"The Legend you beat most":"Your toughest Legend",value:shortLegend(leader.label),
    unit:pct(ratio)+" "+metric+" · "+leader.total+" of "+pluralCount(leader.length,"match","matches"),
    context:caption,visual:meetingStrip(leader.items),
    method:topMatchesMethod+" A Legend needs three completed matches and at least two thirds "+(wins?"wins":"losses")+
      ". Draws count towards meetings. The highest "+metric+" leads, followed by the larger match sample. Identical records share the lead.",
    evidence:()=>table(["Opposing Legend",wins?"Wins":"Losses","Matches",wins?"Win rate":"Loss rate"],
      rows.map(row=>[row.label,row.total,row.length,pct(row.total/row.length)]))+editorialRoundRows(leader.items)};
}

function briefEvent(event){
  const major=majorKind(event),place=locateTournament(event);
  if(major && (place.level==="city" || place.code))return major+" "+place.label;
  return event.title;
}
function opponentStory(p) {
  const all=p.played.filter(m=>m.rivalId && m.rival && !/^unknown(?: opponent)?$/i.test(m.rival));
  const rows=[...groupBy(all,m=>m.rivalId)].map(([key,items])=>({
    key,items,label:items.at(-1).rival,losses:count(items).L
  })).filter(row=>row.items.length>=3 && row.losses>=2)
    .sort((a,b)=>b.losses-a.losses || a.label.localeCompare(b.label,"en") || String(a.key).localeCompare(String(b.key),"en"));
  if(!rows.length)return null;
  const tied=rows.filter(row=>row.losses===rows[0].losses);
  const leader=tied.find(row=>row.items.some(m=>legendBackdrop(m.rivalDeck?.name)));
  if(!leader)return null;
  const draws=tied.filter(g=>g!==leader).slice(0,2).map(row=>row.label);
  if(tied.length>3)draws.push(pluralCount(tied.length-3,"other"));
  const tie=draws.length?"Tied with "+englishList.format(draws)+". ":"";
  const meetings=[...new Set(leader.items.map(m=>m.event))];
  const events=meetings.slice(0,4).map(briefEvent);
  if(meetings.length>4)events.push(pluralCount(meetings.length-4,"other tournament"));
  const decks=groups(leader.items,m=>m.rivalDeck?.name && cleanLegend(m.rivalDeck.name),(_,ms)=>ms.at(-1).rivalDeck.name);
  const deck=decks.find(d=>legendBackdrop(d.label)).label;
  return {id:"nemesis",artLegend:deck,kicker:"Season nemesis",
    title:"Your toughest opponent",value:leader.label,
    unit:pluralCount(leader.losses,"match loss","match losses")+" in "+pluralCount(leader.items.length,"meeting"),
    context:tie+"You met at "+englishList.format(events)+". Their recorded Legend was "+shortLegend(deck)+".",
    visual:meetingStrip(leader.items),method:topMatchesMethod+" The highest number of match losses leads. Equal totals share first place."+
      " An opponent needs at least three meetings and two wins against you. The portrait uses their most frequently recorded Legend in those meetings.",
    evidence:()=>table(["Opponent","Meetings","Match losses"],rows.map(r=>[r.label,r.items.length,r.losses]))+
      editorialRoundRows(leader.items)};
}

function streakStory(p) {
  const run=p.streak;
  if(run.length<2)return null;
  const first=run[0],last=run.at(-1);
  return {id:"streak",artLegend:first.event.deck?.name,kicker:"Round by round",title:"Your longest winning streak",value:String(run.length),unit:"consecutive match wins",
    context:"You won rounds "+fmt(first.round)+" through "+fmt(last.round)+" at "+first.event.title+" ("+date(first.event.date)+(first.phase?", "+first.phase:"")+").",
    visual:editorialRun(run),method:topMatchesMethod+" A streak needs at least two wins in consecutive numbered rounds of the same tournament stage. A loss, draw, bye, missing round or change of stage ends it. If two streaks are equally long, we show the earlier one.",
    evidence:()=>editorialRoundRows(run)};
}

function mirrorStory(p) {
  if(!p.mirrors.length)return null;
  const stats=count(p.mirrors);
  const legends=groups(p.mirrors.filter(m=>m.ownDeck?.name || m.rivalDeck?.name),
    m=>cleanLegend(m.ownDeck?.name || m.rivalDeck.name),(_,ms)=>ms[0].ownDeck?.name || ms[0].rivalDeck.name);
  const featured=legends[0];
  return {id:"mirror",kicker:"Mirror Match",title:"Mirror Match",artLegend:featured?.label || null,
    value:pct(rate(stats)),stats,total:p.mirrors.length,legendMatches:featured?.length || 0,
    method:"Wins divided by all completed individual matches in which both players used the same Legend. Draws count towards the total. Byes, intentional draws and matches with an unidentified Legend are excluded.",
    evidence:()=>editorialRoundRows(p.mirrors)};
}

function regionalStory(p) {
  const events=p.honors.championships;
  if(!events.length)return null;
  const placed=p.honors.bestRC, best=placed || events[0];
  const published=publishedRecord(best.published);
  const played=best.matches.filter(isPlayed);
  const wld=published?record(published)+" in the standings":played.length?series(played)+" in played rounds":"No final record listed";
  const qualification=String(p.year)==="2026" && /europe|north america/i.test(best.title);
  const earlier=p.honors.rqTop64.filter(e=>e.date<best.date);
  const invitationEvidence=qualification?"<p>In 2026 a Regional Qualifier Top 64 earned an invitation usable in Europe or North America. "+link("Riot’s championship announcement","https://playriftbound.com/en-us/news/organizedplay/2026-regional-championship-info/")+"</p>"+
    (earlier.length?evidenceHeading("Your earlier Top 64 qualifier finishes")+editorialEventRows(earlier,e=>finishText(e)):""):"";
  const art=legendBackdrop(best.deck?.name,true);
  const printingNote=!best.deck?.name?" Legend unlisted.":art?.variant!=="alternate"?" Alternate art unavailable for this Legend.":"";
  const ahead=best.place && best.field>=best.place && best.field>1?pct((best.field-best.place)/best.field):null;
  return {id:"regional",featuredEvent:best,artLegend:best.deck?.name || null,alternate:true,kicker:"Regional Championship",title:placed?"Your best RC performance":"You played at the championship",
    value:placed?"#"+fmt(best.place):String(events.length),unit:placed && best.field>=best.place?"out of "+pluralCount(best.field,"player"):placed?"in the final standings":noun(events.length,"championship appearance"),
    context:best.title+" · "+date(best.date)+"."+printingNote,percentile:ahead?"Better than "+ahead+" of the players":null,field:placed?fieldPosition(best):"",visual:editorialSplits([wld,...(best.deck?.name?[shortLegend(best.deck.name)]:[])]),
    method:"If you played several Regional Championships, we show your highest published finish and use the earlier date to break a tie. The field size and match record come from that tournament. If the organizer didn’t publish a record, we use the results of the rounds you played. A championship result tells us you competed there, but not how you qualified.",
    evidence:()=>editorialEventRows(events,e=>[e.place?finishText(e):"No finish listed",e.published?record(e.published)+" in the standings":"No published match record",e.deck?.name].filter(Boolean).join(" · "))+
      editorialRoundRows(p.played.filter(m=>events.includes(m.event)))+invitationEvidence};
}

function otherSeasonStories(p) {
  const result=[],total=p.events.length;
  if(total>=2) {
    const peak=p.dateBins[0],peaks=p.dateBins.filter(g=>g.length===peak.length);
    result.push({id:"calendar",kicker:"The calendar",title:peaks.length===1?month(peak.label)+" was your busiest month":"A tie for your busiest month",
      value:String(peak.length),unit:(peak.length===1?"tournament":"tournaments")+" in "+month(peak.label),
      context:peaks.length===1?"You played "+outOf(peak.length,total)+" tournaments that month.":englishList.format(peaks.map(g=>month(g.label)))+" each had "+pluralCount(peak.length,"tournament")+".",
      visual:editorialCalendar(p.events),method:"Each tournament counts once, in the month it started. Team tournaments count too. With at least two tournaments, we can show your busiest month and any ties.",evidence:()=>editorialEventRows(p.events)});
  }
  const venue=p.stores[0],named=p.events.filter(e=>e.store);
  if(venue?.length>=3 && p.stores.filter(g=>g.length===venue.length).length===1) {
    result.push({id:"home",featuredEvents:venue.items,kicker:"Home table",title:"The venue you kept coming back to",value:String(venue.length),unit:"visits to "+venue.label,
      context:"You played here more often than anywhere else. "+pluralCount(named.length,"tournament")+" listed a venue.",visual:editorialSplits(venue.items.slice(0,3).map(e=>date(e.date))),
      method:"We count one visit per tournament that lists a venue. This story appears when you’ve played at the same venue at least three times and visited it more often than any other.",evidence:()=>editorialEventRows(named,e=>e.store)});
  }
  // With limited opponent or Legend information, a finish still tells an
  // independently sourced story, including when a local event has a small field.
  const ranked=p.placements;
  const best=p.honors.bestRQ || p.honors.bestMajor || p.comparables[0] || ranked[0];
  if(best && !p.honors.championships.includes(best)) {
    const major=p.honors.majorEvents.includes(best),ratio=validRatio(best);
    result.push({id:"finish",featuredEvent:best,artLegend:best.deck?.name,kicker:major?"The major circuit":"In the standings",title:major?"Your best RQ finish":ratio?"Your best finish by field size":"Your highest finish",
      value:"#"+fmt(best.place),unit:ratio?"out of "+pluralCount(best.field,"player"):"in the final standings",context:best.title+" · "+date(best.date)+".",
      field:ratio?fieldPosition(best):"",visual:"",
      method:major?"This is your highest finish at an individual Regional Qualifier. Showdowns and Pre-Regional tournaments don’t count.":
        ratio?"We divide your finishing place by the number of players. The smallest percentage is your best finish by field size. We compare solo tournaments that list both numbers.":"This is your highest finish among solo tournaments with published standings.",
      evidence:()=>editorialEventRows(major?p.honors.majorEvents.filter(e=>majorKind(e)==="RQ"):ranked,e=>e.place?finishText(e):"No finish listed")});
  }
  const sc=p.honors.scorecard;
  if(sc.sample)result.push({id:"scorecard",kicker:"The scorecard",title:"How your matches added up",value:record(sc),unit:"wins · losses · draws",
    context:scorecardSource(p),visual:editorialSplits([pct(sc.rate)+" match win rate",outOf(sc.W,sc.sample)+" won"]),
    method:scorecardMethod,evidence:()=>scorecardEvidence(p)});
  return result;
}
const scorecardMethod="Your win rate is the share of matches you won, with draws included in the total. We use individual round results when available and leave out byes, intentional draws and team matches. If round results are missing for the whole season, we use the published records from solo tournaments, following each organizer’s scoring rules.";
function scorecardEvidence(p) {
  return p.played.length?editorialRoundRows(p.played):editorialEventRows(p.events.filter(e=>!isTeamEvent(e) && publishedRecord(e.published)),e=>record(e.published)+" published W–L–D");
}

function editorialStories(p) {
  const events=p.events,total=events.length;
  if(!total)return [];
  const known=events.filter(e=>e.deck?.name);
  const artMethod="A main-event Regional Championship result unlocks alternate Legend art when that printing exists. Otherwise, you’ll see the standard art.";
  const opening={id:"opening",kicker:"Season introduction",title:"Riftbound Wrapped",count:total,opponents:p.rivals.length};
  const topEvents=events.filter(tierZeroKind);
  const circuit={id:"circuit",kicker:"Tournament timeline",title:"Your tournament trail",tierZero:topEvents.length>0,events:topEvents.length?topEvents:events};
  const regional=regionalStory(p),streak=streakStory(p);
  const identity=mostPlayedStory(p,known);
  const chapters=[legendDuel(p,"W"),legendDuel(p,"L"),opponentStory(p),streak,regional].filter(Boolean);
  const other=otherSeasonStories(p);
  const championship=Boolean(regional);
  const rich=total>=3 || p.played.length>=8;
  const wanted=total===1?(p.played.length>=4?3:2):rich?Math.min(8,Math.max(4,chapters.length+(championship?0:1))):3;
  const homeBase=p.stores[0]?.length>=total*.6;
  const topFinish=p.honors.bestMajor && p.honors.bestMajor.place<=64;
  const sortPriority=c=>({regional:110,identity:95,streak:90,matchup:85,"tough-legend":80,nemesis:75,
    finish:p.honors.bestMajor?73:62,home:homeBase && !topFinish?74:69,calendar:60,scorecard:55}[c.id]);
  const order={opening:0,calendar:1,home:2,identity:3,scorecard:5,matchup:6,mirror:6.5,"tough-legend":7,nemesis:8,streak:9,finish:10,regional:11};
  const selected=[...chapters,...other].sort((a,b)=>sortPriority(b)-sortPriority(a)).slice(0,wanted);
  const qualifier=other.find(c=>c.id==="finish" && p.honors.bestRQ);
  if(qualifier && !selected.includes(qualifier))selected.push(qualifier);
  const mirror=mirrorStory(p);
  if(mirror)selected.push(mirror);
  selected.sort((a,b)=>order[a.id]-order[b.id]);
  const highlightIds=[regional && "regional",topFinish && "finish",p.streak.length>=5 && "streak",
    homeBase && "home",p.streak.length>=2 && "streak"];
  const highlight=highlightIds.map(id=>selected.find(c=>c.id===id)).find(Boolean);
  if(highlight && selected.at(-1)!==highlight){
    selected.splice(selected.indexOf(highlight),1);
    selected.push(highlight);
  }
  const h=p.honors;
  const final={id:"final",highlightId:(regional || selected.at(-1))?.id,kicker:"Your season card",title:h.title,value:h.rank,
    unit:"",context:p.name+" · "+p.year+" · "+pluralCount(total,"tournament"),visual:"",
    method:[h.titleReason+" "+h.rankReason,scorecardSource(p)+" "+scorecardMethod,
      "Your best RC and RQ finishes come from the final standings in each circuit. Season tags use your solo results. To earn a Legend’s main tag, you need to bring that champion at least three times and to at least 60% of the tournaments that list your Legend. At least half of your solo results must list a Legend.",artMethod].join("\n\n"),
    evidence:()=>(h.tags.length?evidenceHeading("Season tags")+h.tags.map(t=>'<details><summary>'+esc(t.label)+'</summary><p>'+esc(t.reason)+'</p>'+
      editorialEventRows(t.events,e=>[e.deck?.name,e.place?finishText(e):"",e.category].filter(Boolean).join(" · "))+'</details>').join(""):"")+
      evidenceHeading("Season appearances and Legends")+knownDeckEvidence(events)+evidenceHeading("Win rate")+scorecardEvidence(p)+
      (h.majorEvents.length?evidenceHeading("Regional Qualifiers and Championships")+editorialEventRows(h.majorEvents,e=>[majorKind(e),e.place?finishText(e):"No finish listed"].join(" · ")):"")};
  const deck=[opening,...(identity?[identity]:[]),circuit,...selected,final];
  const destinations={
    "rc-competitor":["regional"],"rc-winner":["regional"],"rq-winner":["finish","circuit"],
    "legend-main":["identity"],explorer:["identity"],"on-tour":["circuit"],local:["home","circuit"],
    "local-champion":["home","circuit"],"mirror-breaker":["mirror"],"win-streak":["streak"],
    "rq-regular":["circuit"],"rq-competitor":["circuit"],"top-eight":["finish","regional","circuit"],
    "regional-finalist":["finish","regional","circuit"],"regional-top-eight":["finish","regional","circuit"]
  };
  for(const tag of h.tags){
    const candidates=destinations[tag.kind] || [];
    const target=candidates.map(id=>deck.find(c=>c.id===id)).find(c=>{
      if(!c)return false;
      if(c.featuredEvent)return tag.events.some(e=>e.key===c.featuredEvent.key);
      if(c.featuredEvents)return tag.events.some(e=>c.featuredEvents.some(venue=>venue.key===e.key));
      return true;
    }) || circuit;
    (target.tags??=[]).push(tag);
  }
  return deck;
}

/*! fflate 0.8.2
MIT License

Copyright (c) 2023 Arjun Barrett

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
!function(f){typeof module!='undefined'&&typeof exports=='object'?module.exports=f():typeof define!='undefined'&&define.amd?define(f):(typeof self!='undefined'?self:this).fflate=f()}(function(){var _e={};"use strict";var t=(typeof module!='undefined'&&typeof exports=='object'?function(_f){"use strict";var e,t=";var __w=require('worker_threads');__w.parentPort.on('message',function(m){onmessage({data:m})}),postMessage=function(m,t){__w.parentPort.postMessage(m,t)},close=process.exit;self=global";try{e=require("worker_threads").Worker}catch(e){}exports.default=e?function(r,n,o,a,s){var u=!1,i=new e(r+t,{eval:!0}).on("error",(function(e){return s(e,null)})).on("message",(function(e){return s(null,e)})).on("exit",(function(e){e&&!u&&s(Error("exited with code "+e),null)}));return i.postMessage(o,a),i.terminate=function(){return u=!0,e.prototype.terminate.call(i)},i}:function(e,t,r,n,o){setImmediate((function(){return o(Error("async operations unsupported - update to Node 12+ (or Node 10-11 with the --experimental-worker CLI flag)"),null)}));var a=function(){};return{terminate:a,postMessage:a}};return _f}:function(_f){"use strict";var e={};_f.default=function(r,t,s,a,n){var o=new Worker(e[t]||(e[t]=URL.createObjectURL(new Blob([r+';addEventListener("error",function(e){e=e.error;postMessage({$e$:[e.message,e.code,e.stack]})})'],{type:"text/javascript"}))));return o.onmessage=function(e){var r=e.data,t=r.$e$;if(t){var s=Error(t[0]);s.code=t[1],s.stack=t[2],n(s,null)}else n(null,r)},o.postMessage(s,a),o};return _f})({}),n=Uint8Array,r=Uint16Array,e=Int32Array,i=new n([0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0,0,0,0]),o=new n([0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13,0,0]),s=new n([16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15]),a=function(t,n){for(var i=new r(31),o=0;o<31;++o)i[o]=n+=1<<t[o-1];var s=new e(i[30]);for(o=1;o<30;++o)for(var a=i[o];a<i[o+1];++a)s[a]=a-i[o]<<5|o;return{b:i,r:s}},u=a(i,2),h=u.b,f=u.r;h[28]=258,f[258]=28;for(var l=a(o,0),c=l.b,p=l.r,v=new r(32768),d=0;d<32768;++d){var g=(43690&d)>>1|(21845&d)<<1;v[d]=((65280&(g=(61680&(g=(52428&g)>>2|(13107&g)<<2))>>4|(3855&g)<<4))>>8|(255&g)<<8)>>1}var y=function(t,n,e){for(var i=t.length,o=0,s=new r(n);o<i;++o)t[o]&&++s[t[o]-1];var a,u=new r(n);for(o=1;o<n;++o)u[o]=u[o-1]+s[o-1]<<1;if(e){a=new r(1<<n);var h=15-n;for(o=0;o<i;++o)if(t[o])for(var f=o<<4|t[o],l=n-t[o],c=u[t[o]-1]++<<l,p=c|(1<<l)-1;c<=p;++c)a[v[c]>>h]=f}else for(a=new r(i),o=0;o<i;++o)t[o]&&(a[o]=v[u[t[o]-1]++]>>15-t[o]);return a},m=new n(288);for(d=0;d<144;++d)m[d]=8;for(d=144;d<256;++d)m[d]=9;for(d=256;d<280;++d)m[d]=7;for(d=280;d<288;++d)m[d]=8;var b=new n(32);for(d=0;d<32;++d)b[d]=5;var w=y(m,9,0),x=y(m,9,1),z=y(b,5,0),k=y(b,5,1),M=function(t){for(var n=t[0],r=1;r<t.length;++r)t[r]>n&&(n=t[r]);return n},S=function(t,n,r){var e=n/8|0;return(t[e]|t[e+1]<<8)>>(7&n)&r},A=function(t,n){var r=n/8|0;return(t[r]|t[r+1]<<8|t[r+2]<<16)>>(7&n)},T=function(t){return(t+7)/8|0},D=function(t,r,e){return(null==r||r<0)&&(r=0),(null==e||e>t.length)&&(e=t.length),new n(t.subarray(r,e))};_e.FlateErrorCode={UnexpectedEOF:0,InvalidBlockType:1,InvalidLengthLiteral:2,InvalidDistance:3,StreamFinished:4,NoStreamHandler:5,InvalidHeader:6,NoCallback:7,InvalidUTF8:8,ExtraFieldTooLong:9,InvalidDate:10,FilenameTooLong:11,StreamFinishing:12,InvalidZipData:13,UnknownCompressionMethod:14};var C=["unexpected EOF","invalid block type","invalid length/literal","invalid distance","stream finished","no stream handler",,"no callback","invalid UTF-8 data","extra field too long","date not in range 1980-2099","filename too long","stream finishing","invalid zip data"],I=function(t,n,r){var e=Error(n||C[t]);if(e.code=t,Error.captureStackTrace&&Error.captureStackTrace(e,I),!r)throw e;return e},U=function(t,r,e,a){var u=t.length,f=a?a.length:0;if(!u||r.f&&!r.l)return e||new n(0);var l=!e,p=l||2!=r.i,v=r.i;l&&(e=new n(3*u));var d=function(t){var r=e.length;if(t>r){var i=new n(Math.max(2*r,t));i.set(e),e=i}},g=r.f||0,m=r.p||0,b=r.b||0,w=r.l,z=r.d,C=r.m,U=r.n,F=8*u;do{if(!w){g=S(t,m,1);var E=S(t,m+1,3);if(m+=3,!E){var Z=t[(J=T(m)+4)-4]|t[J-3]<<8,q=J+Z;if(q>u){v&&I(0);break}p&&d(b+Z),e.set(t.subarray(J,q),b),r.b=b+=Z,r.p=m=8*q,r.f=g;continue}if(1==E)w=x,z=k,C=9,U=5;else if(2==E){var O=S(t,m,31)+257,G=S(t,m+10,15)+4,L=O+S(t,m+5,31)+1;m+=14;for(var H=new n(L),j=new n(19),N=0;N<G;++N)j[s[N]]=S(t,m+3*N,7);m+=3*G;var P=M(j),B=(1<<P)-1,Y=y(j,P,1);for(N=0;N<L;){var J,K=Y[S(t,m,B)];if(m+=15&K,(J=K>>4)<16)H[N++]=J;else{var Q=0,R=0;for(16==J?(R=3+S(t,m,3),m+=2,Q=H[N-1]):17==J?(R=3+S(t,m,7),m+=3):18==J&&(R=11+S(t,m,127),m+=7);R--;)H[N++]=Q}}var V=H.subarray(0,O),W=H.subarray(O);C=M(V),U=M(W),w=y(V,C,1),z=y(W,U,1)}else I(1);if(m>F){v&&I(0);break}}p&&d(b+131072);for(var X=(1<<C)-1,$=(1<<U)-1,_=m;;_=m){var tt=(Q=w[A(t,m)&X])>>4;if((m+=15&Q)>F){v&&I(0);break}if(Q||I(2),tt<256)e[b++]=tt;else{if(256==tt){_=m,w=null;break}var nt=tt-254;tt>264&&(nt=S(t,m,(1<<(it=i[N=tt-257]))-1)+h[N],m+=it);var rt=z[A(t,m)&$],et=rt>>4;if(rt||I(3),m+=15&rt,W=c[et],et>3){var it=o[et];W+=A(t,m)&(1<<it)-1,m+=it}if(m>F){v&&I(0);break}p&&d(b+131072);var ot=b+nt;if(b<W){var st=f-W,at=Math.min(W,ot);for(st+b<0&&I(3);b<at;++b)e[b]=a[st+b]}for(;b<ot;++b)e[b]=e[b-W]}}r.l=w,r.p=_,r.b=b,r.f=g,w&&(g=1,r.m=C,r.d=z,r.n=U)}while(!g);return b!=e.length&&l?D(e,0,b):e.subarray(0,b)},F=function(t,n,r){var e=n/8|0;t[e]|=r<<=7&n,t[e+1]|=r>>8},E=function(t,n,r){var e=n/8|0;t[e]|=r<<=7&n,t[e+1]|=r>>8,t[e+2]|=r>>16},Z=function(t,e){for(var i=[],o=0;o<t.length;++o)t[o]&&i.push({s:o,f:t[o]});var s=i.length,a=i.slice();if(!s)return{t:N,l:0};if(1==s){var u=new n(i[0].s+1);return u[i[0].s]=1,{t:u,l:1}}i.sort((function(t,n){return t.f-n.f})),i.push({s:-1,f:25001});var h=i[0],f=i[1],l=0,c=1,p=2;for(i[0]={s:-1,f:h.f+f.f,l:h,r:f};c!=s-1;)h=i[i[l].f<i[p].f?l++:p++],f=i[l!=c&&i[l].f<i[p].f?l++:p++],i[c++]={s:-1,f:h.f+f.f,l:h,r:f};var v=a[0].s;for(o=1;o<s;++o)a[o].s>v&&(v=a[o].s);var d=new r(v+1),g=q(i[c-1],d,0);if(g>e){o=0;var y=0,m=g-e,b=1<<m;for(a.sort((function(t,n){return d[n.s]-d[t.s]||t.f-n.f}));o<s;++o){var w=a[o].s;if(!(d[w]>e))break;y+=b-(1<<g-d[w]),d[w]=e}for(y>>=m;y>0;){var x=a[o].s;d[x]<e?y-=1<<e-d[x]++-1:++o}for(;o>=0&&y;--o){var z=a[o].s;d[z]==e&&(--d[z],++y)}g=e}return{t:new n(d),l:g}},q=function(t,n,r){return-1==t.s?Math.max(q(t.l,n,r+1),q(t.r,n,r+1)):n[t.s]=r},O=function(t){for(var n=t.length;n&&!t[--n];);for(var e=new r(++n),i=0,o=t[0],s=1,a=function(t){e[i++]=t},u=1;u<=n;++u)if(t[u]==o&&u!=n)++s;else{if(!o&&s>2){for(;s>138;s-=138)a(32754);s>2&&(a(s>10?s-11<<5|28690:s-3<<5|12305),s=0)}else if(s>3){for(a(o),--s;s>6;s-=6)a(8304);s>2&&(a(s-3<<5|8208),s=0)}for(;s--;)a(o);s=1,o=t[u]}return{c:e.subarray(0,i),n:n}},G=function(t,n){for(var r=0,e=0;e<n.length;++e)r+=t[e]*n[e];return r},L=function(t,n,r){var e=r.length,i=T(n+2);t[i]=255&e,t[i+1]=e>>8,t[i+2]=255^t[i],t[i+3]=255^t[i+1];for(var o=0;o<e;++o)t[i+o+4]=r[o];return 8*(i+4+e)},H=function(t,n,e,a,u,h,f,l,c,p,v){F(n,v++,e),++u[256];for(var d=Z(u,15),g=d.t,x=d.l,k=Z(h,15),M=k.t,S=k.l,A=O(g),T=A.c,D=A.n,C=O(M),I=C.c,U=C.n,q=new r(19),H=0;H<T.length;++H)++q[31&T[H]];for(H=0;H<I.length;++H)++q[31&I[H]];for(var j=Z(q,7),N=j.t,P=j.l,B=19;B>4&&!N[s[B-1]];--B);var Y,J,K,Q,R=p+5<<3,V=G(u,m)+G(h,b)+f,W=G(u,g)+G(h,M)+f+14+3*B+G(q,N)+2*q[16]+3*q[17]+7*q[18];if(c>=0&&R<=V&&R<=W)return L(n,v,t.subarray(c,c+p));if(F(n,v,1+(W<V)),v+=2,W<V){Y=y(g,x,0),J=g,K=y(M,S,0),Q=M;var X=y(N,P,0);for(F(n,v,D-257),F(n,v+5,U-1),F(n,v+10,B-4),v+=14,H=0;H<B;++H)F(n,v+3*H,N[s[H]]);v+=3*B;for(var $=[T,I],_=0;_<2;++_){var tt=$[_];for(H=0;H<tt.length;++H)F(n,v,X[rt=31&tt[H]]),v+=N[rt],rt>15&&(F(n,v,tt[H]>>5&127),v+=tt[H]>>12)}}else Y=w,J=m,K=z,Q=b;for(H=0;H<l;++H){var nt=a[H];if(nt>255){var rt;E(n,v,Y[257+(rt=nt>>18&31)]),v+=J[rt+257],rt>7&&(F(n,v,nt>>23&31),v+=i[rt]);var et=31&nt;E(n,v,K[et]),v+=Q[et],et>3&&(E(n,v,nt>>5&8191),v+=o[et])}else E(n,v,Y[nt]),v+=J[nt]}return E(n,v,Y[256]),v+J[256]},j=new e([65540,131080,131088,131104,262176,1048704,1048832,2114560,2117632]),N=new n(0),P=function(t,s,a,u,h,l){var c=l.z||t.length,v=new n(u+c+5*(1+Math.ceil(c/7e3))+h),d=v.subarray(u,v.length-h),g=l.l,y=7&(l.r||0);if(s){y&&(d[0]=l.r>>3);for(var m=j[s-1],b=m>>13,w=8191&m,x=(1<<a)-1,z=l.p||new r(32768),k=l.h||new r(x+1),M=Math.ceil(a/3),S=2*M,A=function(n){return(t[n]^t[n+1]<<M^t[n+2]<<S)&x},C=new e(25e3),I=new r(288),U=new r(32),F=0,E=0,Z=l.i||0,q=0,O=l.w||0,G=0;Z+2<c;++Z){var N=A(Z),P=32767&Z,B=k[N];if(z[P]=B,k[N]=P,O<=Z){var Y=c-Z;if((F>7e3||q>24576)&&(Y>423||!g)){y=H(t,d,0,C,I,U,E,q,G,Z-G,y),q=F=E=0,G=Z;for(var J=0;J<286;++J)I[J]=0;for(J=0;J<30;++J)U[J]=0}var K=2,Q=0,R=w,V=P-B&32767;if(Y>2&&N==A(Z-V))for(var W=Math.min(b,Y)-1,X=Math.min(32767,Z),$=Math.min(258,Y);V<=X&&--R&&P!=B;){if(t[Z+K]==t[Z+K-V]){for(var _=0;_<$&&t[Z+_]==t[Z+_-V];++_);if(_>K){if(K=_,Q=V,_>W)break;var tt=Math.min(V,_-2),nt=0;for(J=0;J<tt;++J){var rt=Z-V+J&32767,et=rt-z[rt]&32767;et>nt&&(nt=et,B=rt)}}}V+=(P=B)-(B=z[P])&32767}if(Q){C[q++]=268435456|f[K]<<18|p[Q];var it=31&f[K],ot=31&p[Q];E+=i[it]+o[ot],++I[257+it],++U[ot],O=Z+K,++F}else C[q++]=t[Z],++I[t[Z]]}}for(Z=Math.max(Z,O);Z<c;++Z)C[q++]=t[Z],++I[t[Z]];y=H(t,d,g,C,I,U,E,q,G,Z-G,y),g||(l.r=7&y|d[y/8|0]<<3,y-=7,l.h=k,l.p=z,l.i=Z,l.w=O)}else{for(Z=l.w||0;Z<c+g;Z+=65535){var st=Z+65535;st>=c&&(d[y/8|0]=g,st=c),y=L(d,y+1,t.subarray(Z,st))}l.i=c}return D(v,0,u+T(y)+h)},B=function(){for(var t=new Int32Array(256),n=0;n<256;++n){for(var r=n,e=9;--e;)r=(1&r&&-306674912)^r>>>1;t[n]=r}return t}(),Y=function(){var t=-1;return{p:function(n){for(var r=t,e=0;e<n.length;++e)r=B[255&r^n[e]]^r>>>8;t=r},d:function(){return~t}}},J=function(){var t=1,n=0;return{p:function(r){for(var e=t,i=n,o=0|r.length,s=0;s!=o;){for(var a=Math.min(s+2655,o);s<a;++s)i+=e+=r[s];e=(65535&e)+15*(e>>16),i=(65535&i)+15*(i>>16)}t=e,n=i},d:function(){return(255&(t%=65521))<<24|(65280&t)<<8|(255&(n%=65521))<<8|n>>8}}},K=function(t,r,e,i,o){if(!o&&(o={l:1},r.dictionary)){var s=r.dictionary.subarray(-32768),a=new n(s.length+t.length);a.set(s),a.set(t,s.length),t=a,o.w=s.length}return P(t,null==r.level?6:r.level,null==r.mem?o.l?Math.ceil(1.5*Math.max(8,Math.min(13,Math.log(t.length)))):20:12+r.mem,e,i,o)},Q=function(t,n){var r={};for(var e in t)r[e]=t[e];for(var e in n)r[e]=n[e];return r},R=function(t,n,r){for(var e=t(),i=""+t,o=i.slice(i.indexOf("[")+1,i.lastIndexOf("]")).replace(/\s+/g,"").split(","),s=0;s<e.length;++s){var a=e[s],u=o[s];if("function"==typeof a){n+=";"+u+"=";var h=""+a;if(a.prototype)if(-1!=h.indexOf("[native code]")){var f=h.indexOf(" ",8)+1;n+=h.slice(f,h.indexOf("(",f))}else for(var l in n+=h,a.prototype)n+=";"+u+".prototype."+l+"="+a.prototype[l];else n+=h}else r[u]=a}return n},V=[],W=function(t){var n=[];for(var r in t)t[r].buffer&&n.push((t[r]=new t[r].constructor(t[r])).buffer);return n},X=function(n,r,e,i){if(!V[e]){for(var o="",s={},a=n.length-1,u=0;u<a;++u)o=R(n[u],o,s);V[e]={c:R(n[a],o,s),e:s}}var h=Q({},V[e].e);return(0,t.default)(V[e].c+";onmessage=function(e){for(var k in e.data)self[k]=e.data[k];onmessage="+r+"}",e,h,W(h),i)},$=function(){return[n,r,e,i,o,s,h,c,x,k,v,C,y,M,S,A,T,D,I,U,Tt,it,ot]},_=function(){return[n,r,e,i,o,s,f,p,w,m,z,b,v,j,N,y,F,E,Z,q,O,G,L,H,T,D,P,K,kt,it]},tt=function(){return[pt,gt,ct,Y,B]},nt=function(){return[vt,dt]},rt=function(){return[yt,ct,J]},et=function(){return[mt]},it=function(t){return postMessage(t,[t.buffer])},ot=function(t){return t&&{out:t.size&&new n(t.size),dictionary:t.dictionary}},st=function(t,n,r,e,i,o){var s=X(r,e,i,(function(t,n){s.terminate(),o(t,n)}));return s.postMessage([t,n],n.consume?[t.buffer]:[]),function(){s.terminate()}},at=function(t){return t.ondata=function(t,n){return postMessage([t,n],[t.buffer])},function(n){n.data.length?(t.push(n.data[0],n.data[1]),postMessage([n.data[0].length])):t.flush()}},ut=function(t,n,r,e,i,o,s){var a,u=X(t,e,i,(function(t,r){t?(u.terminate(),n.ondata.call(n,t)):Array.isArray(r)?1==r.length?(n.queuedSize-=r[0],n.ondrain&&n.ondrain(r[0])):(r[1]&&u.terminate(),n.ondata.call(n,t,r[0],r[1])):s(r)}));u.postMessage(r),n.queuedSize=0,n.push=function(t,r){n.ondata||I(5),a&&n.ondata(I(4,0,1),null,!!r),n.queuedSize+=t.length,u.postMessage([t,a=r],[t.buffer])},n.terminate=function(){u.terminate()},o&&(n.flush=function(){u.postMessage([])})},ht=function(t,n){return t[n]|t[n+1]<<8},ft=function(t,n){return(t[n]|t[n+1]<<8|t[n+2]<<16|t[n+3]<<24)>>>0},lt=function(t,n){return ft(t,n)+4294967296*ft(t,n+4)},ct=function(t,n,r){for(;r;++n)t[n]=r,r>>>=8},pt=function(t,n){var r=n.filename;if(t[0]=31,t[1]=139,t[2]=8,t[8]=n.level<2?4:9==n.level?2:0,t[9]=3,0!=n.mtime&&ct(t,4,Math.floor(new Date(n.mtime||Date.now())/1e3)),r){t[3]=8;for(var e=0;e<=r.length;++e)t[e+10]=r.charCodeAt(e)}},vt=function(t){31==t[0]&&139==t[1]&&8==t[2]||I(6,"invalid gzip data");var n=t[3],r=10;4&n&&(r+=2+(t[10]|t[11]<<8));for(var e=(n>>3&1)+(n>>4&1);e>0;e-=!t[r++]);return r+(2&n)},dt=function(t){var n=t.length;return(t[n-4]|t[n-3]<<8|t[n-2]<<16|t[n-1]<<24)>>>0},gt=function(t){return 10+(t.filename?t.filename.length+1:0)},yt=function(t,n){var r=n.level,e=0==r?0:r<6?1:9==r?3:2;if(t[0]=120,t[1]=e<<6|(n.dictionary&&32),t[1]|=31-(t[0]<<8|t[1])%31,n.dictionary){var i=J();i.p(n.dictionary),ct(t,2,i.d())}},mt=function(t,n){return(8!=(15&t[0])||t[0]>>4>7||(t[0]<<8|t[1])%31)&&I(6,"invalid zlib data"),(t[1]>>5&1)==+!n&&I(6,"invalid zlib data: "+(32&t[1]?"need":"unexpected")+" dictionary"),2+(t[1]>>3&4)};function bt(t,n){return"function"==typeof t&&(n=t,t={}),this.ondata=n,t}var wt=function(){function t(t,r){if("function"==typeof t&&(r=t,t={}),this.ondata=r,this.o=t||{},this.s={l:0,i:32768,w:32768,z:32768},this.b=new n(98304),this.o.dictionary){var e=this.o.dictionary.subarray(-32768);this.b.set(e,32768-e.length),this.s.i=32768-e.length}}return t.prototype.p=function(t,n){this.ondata(K(t,this.o,0,0,this.s),n)},t.prototype.push=function(t,r){this.ondata||I(5),this.s.l&&I(4);var e=t.length+this.s.z;if(e>this.b.length){if(e>2*this.b.length-32768){var i=new n(-32768&e);i.set(this.b.subarray(0,this.s.z)),this.b=i}var o=this.b.length-this.s.z;this.b.set(t.subarray(0,o),this.s.z),this.s.z=this.b.length,this.p(this.b,!1),this.b.set(this.b.subarray(-32768)),this.b.set(t.subarray(o),32768),this.s.z=t.length-o+32768,this.s.i=32766,this.s.w=32768}else this.b.set(t,this.s.z),this.s.z+=t.length;this.s.l=1&r,(this.s.z>this.s.w+8191||r)&&(this.p(this.b,r||!1),this.s.w=this.s.i,this.s.i-=2)},t.prototype.flush=function(){this.ondata||I(5),this.s.l&&I(4),this.p(this.b,!1),this.s.w=this.s.i,this.s.i-=2},t}();_e.Deflate=wt;var xt=function(){return function(t,n){ut([_,function(){return[at,wt]}],this,bt.call(this,t,n),(function(t){var n=new wt(t.data);onmessage=at(n)}),6,1)}}();function zt(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[_],(function(t){return it(kt(t.data[0],t.data[1]))}),0,r)}function kt(t,n){return K(t,n||{},0,0)}_e.AsyncDeflate=xt,_e.deflate=zt,_e.deflateSync=kt;var Mt=function(){function t(t,r){"function"==typeof t&&(r=t,t={}),this.ondata=r;var e=t&&t.dictionary&&t.dictionary.subarray(-32768);this.s={i:0,b:e?e.length:0},this.o=new n(32768),this.p=new n(0),e&&this.o.set(e)}return t.prototype.e=function(t){if(this.ondata||I(5),this.d&&I(4),this.p.length){if(t.length){var r=new n(this.p.length+t.length);r.set(this.p),r.set(t,this.p.length),this.p=r}}else this.p=t},t.prototype.c=function(t){this.s.i=+(this.d=t||!1);var n=this.s.b,r=U(this.p,this.s,this.o);this.ondata(D(r,n,this.s.b),this.d),this.o=D(r,this.s.b-32768),this.s.b=this.o.length,this.p=D(this.p,this.s.p/8|0),this.s.p&=7},t.prototype.push=function(t,n){this.e(t),this.c(n)},t}();_e.Inflate=Mt;var St=function(){return function(t,n){ut([$,function(){return[at,Mt]}],this,bt.call(this,t,n),(function(t){var n=new Mt(t.data);onmessage=at(n)}),7,0)}}();function At(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[$],(function(t){return it(Tt(t.data[0],ot(t.data[1])))}),1,r)}function Tt(t,n){return U(t,{i:2},n&&n.out,n&&n.dictionary)}_e.AsyncInflate=St,_e.inflate=At,_e.inflateSync=Tt;var Dt=function(){function t(t,n){this.c=Y(),this.l=0,this.v=1,wt.call(this,t,n)}return t.prototype.push=function(t,n){this.c.p(t),this.l+=t.length,wt.prototype.push.call(this,t,n)},t.prototype.p=function(t,n){var r=K(t,this.o,this.v&&gt(this.o),n&&8,this.s);this.v&&(pt(r,this.o),this.v=0),n&&(ct(r,r.length-8,this.c.d()),ct(r,r.length-4,this.l)),this.ondata(r,n)},t.prototype.flush=function(){wt.prototype.flush.call(this)},t}();_e.Gzip=Dt,_e.Compress=Dt;var Ct=function(){return function(t,n){ut([_,tt,function(){return[at,wt,Dt]}],this,bt.call(this,t,n),(function(t){var n=new Dt(t.data);onmessage=at(n)}),8,1)}}();function It(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[_,tt,function(){return[Ut]}],(function(t){return it(Ut(t.data[0],t.data[1]))}),2,r)}function Ut(t,n){n||(n={});var r=Y(),e=t.length;r.p(t);var i=K(t,n,gt(n),8),o=i.length;return pt(i,n),ct(i,o-8,r.d()),ct(i,o-4,e),i}_e.AsyncGzip=Ct,_e.AsyncCompress=Ct,_e.gzip=It,_e.compress=It,_e.gzipSync=Ut,_e.compressSync=Ut;var Ft=function(){function t(t,n){this.v=1,this.r=0,Mt.call(this,t,n)}return t.prototype.push=function(t,r){if(Mt.prototype.e.call(this,t),this.r+=t.length,this.v){var e=this.p.subarray(this.v-1),i=e.length>3?vt(e):4;if(i>e.length){if(!r)return}else this.v>1&&this.onmember&&this.onmember(this.r-e.length);this.p=e.subarray(i),this.v=0}Mt.prototype.c.call(this,r),!this.s.f||this.s.l||r||(this.v=T(this.s.p)+9,this.s={i:0},this.o=new n(0),this.push(new n(0),r))},t}();_e.Gunzip=Ft;var Et=function(){return function(t,n){var r=this;ut([$,nt,function(){return[at,Mt,Ft]}],this,bt.call(this,t,n),(function(t){var n=new Ft(t.data);n.onmember=function(t){return postMessage(t)},onmessage=at(n)}),9,0,(function(t){return r.onmember&&r.onmember(t)}))}}();function Zt(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[$,nt,function(){return[qt]}],(function(t){return it(qt(t.data[0],t.data[1]))}),3,r)}function qt(t,r){var e=vt(t);return e+8>t.length&&I(6,"invalid gzip data"),U(t.subarray(e,-8),{i:2},r&&r.out||new n(dt(t)),r&&r.dictionary)}_e.AsyncGunzip=Et,_e.gunzip=Zt,_e.gunzipSync=qt;var Ot=function(){function t(t,n){this.c=J(),this.v=1,wt.call(this,t,n)}return t.prototype.push=function(t,n){this.c.p(t),wt.prototype.push.call(this,t,n)},t.prototype.p=function(t,n){var r=K(t,this.o,this.v&&(this.o.dictionary?6:2),n&&4,this.s);this.v&&(yt(r,this.o),this.v=0),n&&ct(r,r.length-4,this.c.d()),this.ondata(r,n)},t.prototype.flush=function(){wt.prototype.flush.call(this)},t}();_e.Zlib=Ot;var Gt=function(){return function(t,n){ut([_,rt,function(){return[at,wt,Ot]}],this,bt.call(this,t,n),(function(t){var n=new Ot(t.data);onmessage=at(n)}),10,1)}}();function Lt(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[_,rt,function(){return[Ht]}],(function(t){return it(Ht(t.data[0],t.data[1]))}),4,r)}function Ht(t,n){n||(n={});var r=J();r.p(t);var e=K(t,n,n.dictionary?6:2,4);return yt(e,n),ct(e,e.length-4,r.d()),e}_e.AsyncZlib=Gt,_e.zlib=Lt,_e.zlibSync=Ht;var jt=function(){function t(t,n){Mt.call(this,t,n),this.v=t&&t.dictionary?2:1}return t.prototype.push=function(t,n){if(Mt.prototype.e.call(this,t),this.v){if(this.p.length<6&&!n)return;this.p=this.p.subarray(mt(this.p,this.v-1)),this.v=0}n&&(this.p.length<4&&I(6,"invalid zlib data"),this.p=this.p.subarray(0,-4)),Mt.prototype.c.call(this,n)},t}();_e.Unzlib=jt;var Nt=function(){return function(t,n){ut([$,et,function(){return[at,Mt,jt]}],this,bt.call(this,t,n),(function(t){var n=new jt(t.data);onmessage=at(n)}),11,0)}}();function Pt(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),st(t,n,[$,et,function(){return[Bt]}],(function(t){return it(Bt(t.data[0],ot(t.data[1])))}),5,r)}function Bt(t,n){return U(t.subarray(mt(t,n&&n.dictionary),-4),{i:2},n&&n.out,n&&n.dictionary)}_e.AsyncUnzlib=Nt,_e.unzlib=Pt,_e.unzlibSync=Bt;var Yt=function(){function t(t,n){this.o=bt.call(this,t,n)||{},this.G=Ft,this.I=Mt,this.Z=jt}return t.prototype.i=function(){var t=this;this.s.ondata=function(n,r){t.ondata(n,r)}},t.prototype.push=function(t,r){if(this.ondata||I(5),this.s)this.s.push(t,r);else{if(this.p&&this.p.length){var e=new n(this.p.length+t.length);e.set(this.p),e.set(t,this.p.length)}else this.p=t;this.p.length>2&&(this.s=31==this.p[0]&&139==this.p[1]&&8==this.p[2]?new this.G(this.o):8!=(15&this.p[0])||this.p[0]>>4>7||(this.p[0]<<8|this.p[1])%31?new this.I(this.o):new this.Z(this.o),this.i(),this.s.push(this.p,r),this.p=null)}},t}();_e.Decompress=Yt;var Jt=function(){function t(t,n){Yt.call(this,t,n),this.queuedSize=0,this.G=Et,this.I=St,this.Z=Nt}return t.prototype.i=function(){var t=this;this.s.ondata=function(n,r,e){t.ondata(n,r,e)},this.s.ondrain=function(n){t.queuedSize-=n,t.ondrain&&t.ondrain(n)}},t.prototype.push=function(t,n){this.queuedSize+=t.length,Yt.prototype.push.call(this,t,n)},t}();function Kt(t,n,r){return r||(r=n,n={}),"function"!=typeof r&&I(7),31==t[0]&&139==t[1]&&8==t[2]?Zt(t,n,r):8!=(15&t[0])||t[0]>>4>7||(t[0]<<8|t[1])%31?At(t,n,r):Pt(t,n,r)}function Qt(t,n){return 31==t[0]&&139==t[1]&&8==t[2]?qt(t,n):8!=(15&t[0])||t[0]>>4>7||(t[0]<<8|t[1])%31?Tt(t,n):Bt(t,n)}_e.AsyncDecompress=Jt,_e.decompress=Kt,_e.decompressSync=Qt;var Rt=function(t,r,e,i){for(var o in t){var s=t[o],a=r+o,u=i;Array.isArray(s)&&(u=Q(i,s[1]),s=s[0]),s instanceof n?e[a]=[s,u]:(e[a+="/"]=[new n(0),u],Rt(s,a,e,i))}},Vt="undefined"!=typeof TextEncoder&&new TextEncoder,Wt="undefined"!=typeof TextDecoder&&new TextDecoder,Xt=0;try{Wt.decode(N,{stream:!0}),Xt=1}catch(t){}var $t=function(t){for(var n="",r=0;;){var e=t[r++],i=(e>127)+(e>223)+(e>239);if(r+i>t.length)return{s:n,r:D(t,r-1)};i?3==i?(e=((15&e)<<18|(63&t[r++])<<12|(63&t[r++])<<6|63&t[r++])-65536,n+=String.fromCharCode(55296|e>>10,56320|1023&e)):n+=String.fromCharCode(1&i?(31&e)<<6|63&t[r++]:(15&e)<<12|(63&t[r++])<<6|63&t[r++]):n+=String.fromCharCode(e)}},_t=function(){function t(t){this.ondata=t,Xt?this.t=new TextDecoder:this.p=N}return t.prototype.push=function(t,r){if(this.ondata||I(5),r=!!r,this.t)return this.ondata(this.t.decode(t,{stream:!0}),r),void(r&&(this.t.decode().length&&I(8),this.t=null));this.p||I(4);var e=new n(this.p.length+t.length);e.set(this.p),e.set(t,this.p.length);var i=$t(e),o=i.s,s=i.r;r?(s.length&&I(8),this.p=null):this.p=s,this.ondata(o,r)},t}();_e.DecodeUTF8=_t;var tn=function(){function t(t){this.ondata=t}return t.prototype.push=function(t,n){this.ondata||I(5),this.d&&I(4),this.ondata(nn(t),this.d=n||!1)},t}();function nn(t,r){if(r){for(var e=new n(t.length),i=0;i<t.length;++i)e[i]=t.charCodeAt(i);return e}if(Vt)return Vt.encode(t);var o=t.length,s=new n(t.length+(t.length>>1)),a=0,u=function(t){s[a++]=t};for(i=0;i<o;++i){if(a+5>s.length){var h=new n(a+8+(o-i<<1));h.set(s),s=h}var f=t.charCodeAt(i);f<128||r?u(f):f<2048?(u(192|f>>6),u(128|63&f)):f>55295&&f<57344?(u(240|(f=65536+(1047552&f)|1023&t.charCodeAt(++i))>>18),u(128|f>>12&63),u(128|f>>6&63),u(128|63&f)):(u(224|f>>12),u(128|f>>6&63),u(128|63&f))}return D(s,0,a)}function rn(t,n){if(n){for(var r="",e=0;e<t.length;e+=16384)r+=String.fromCharCode.apply(null,t.subarray(e,e+16384));return r}if(Wt)return Wt.decode(t);var i=$t(t),o=i.s;return(r=i.r).length&&I(8),o}_e.EncodeUTF8=tn,_e.strToU8=nn,_e.strFromU8=rn;var en=function(t){return 1==t?3:t<6?2:9==t?1:0},on=function(t,n){return n+30+ht(t,n+26)+ht(t,n+28)},sn=function(t,n,r){var e=ht(t,n+28),i=rn(t.subarray(n+46,n+46+e),!(2048&ht(t,n+8))),o=n+46+e,s=ft(t,n+20),a=r&&4294967295==s?an(t,o):[s,ft(t,n+24),ft(t,n+42)],u=a[0],h=a[1],f=a[2];return[ht(t,n+10),u,h,i,o+ht(t,n+30)+ht(t,n+32),f]},an=function(t,n){for(;1!=ht(t,n);n+=4+ht(t,n+2));return[lt(t,n+12),lt(t,n+4),lt(t,n+20)]},un=function(t){var n=0;if(t)for(var r in t){var e=t[r].length;e>65535&&I(9),n+=e+4}return n},hn=function(t,n,r,e,i,o,s,a){var u=e.length,h=r.extra,f=a&&a.length,l=un(h);ct(t,n,null!=s?33639248:67324752),n+=4,null!=s&&(t[n++]=20,t[n++]=r.os),t[n]=20,n+=2,t[n++]=r.flag<<1|(o<0&&8),t[n++]=i&&8,t[n++]=255&r.compression,t[n++]=r.compression>>8;var c=new Date(null==r.mtime?Date.now():r.mtime),p=c.getFullYear()-1980;if((p<0||p>119)&&I(10),ct(t,n,p<<25|c.getMonth()+1<<21|c.getDate()<<16|c.getHours()<<11|c.getMinutes()<<5|c.getSeconds()>>1),n+=4,-1!=o&&(ct(t,n,r.crc),ct(t,n+4,o<0?-o-2:o),ct(t,n+8,r.size)),ct(t,n+12,u),ct(t,n+14,l),n+=16,null!=s&&(ct(t,n,f),ct(t,n+6,r.attrs),ct(t,n+10,s),n+=14),t.set(e,n),n+=u,l)for(var v in h){var d=h[v],g=d.length;ct(t,n,+v),ct(t,n+2,g),t.set(d,n+4),n+=4+g}return f&&(t.set(a,n),n+=f),n},fn=function(t,n,r,e,i){ct(t,n,101010256),ct(t,n+8,r),ct(t,n+10,r),ct(t,n+12,e),ct(t,n+16,i)},ln=function(){function t(t){this.filename=t,this.c=Y(),this.size=0,this.compression=0}return t.prototype.process=function(t,n){this.ondata(null,t,n)},t.prototype.push=function(t,n){this.ondata||I(5),this.c.p(t),this.size+=t.length,n&&(this.crc=this.c.d()),this.process(t,n||!1)},t}();_e.ZipPassThrough=ln;var cn=function(){function t(t,n){var r=this;n||(n={}),ln.call(this,t),this.d=new wt(n,(function(t,n){r.ondata(null,t,n)})),this.compression=8,this.flag=en(n.level)}return t.prototype.process=function(t,n){try{this.d.push(t,n)}catch(t){this.ondata(t,null,n)}},t.prototype.push=function(t,n){ln.prototype.push.call(this,t,n)},t}();_e.ZipDeflate=cn;var pn=function(){function t(t,n){var r=this;n||(n={}),ln.call(this,t),this.d=new xt(n,(function(t,n,e){r.ondata(t,n,e)})),this.compression=8,this.flag=en(n.level),this.terminate=this.d.terminate}return t.prototype.process=function(t,n){this.d.push(t,n)},t.prototype.push=function(t,n){ln.prototype.push.call(this,t,n)},t}();_e.AsyncZipDeflate=pn;var vn=function(){function t(t){this.ondata=t,this.u=[],this.d=1}return t.prototype.add=function(t){var r=this;if(this.ondata||I(5),2&this.d)this.ondata(I(4+8*(1&this.d),0,1),null,!1);else{var e=nn(t.filename),i=e.length,o=t.comment,s=o&&nn(o),a=i!=t.filename.length||s&&o.length!=s.length,u=i+un(t.extra)+30;i>65535&&this.ondata(I(11,0,1),null,!1);var h=new n(u);hn(h,0,t,e,a,-1);var f=[h],l=function(){for(var t=0,n=f;t<n.length;t++)r.ondata(null,n[t],!1);f=[]},c=this.d;this.d=0;var p=this.u.length,v=Q(t,{f:e,u:a,o:s,t:function(){t.terminate&&t.terminate()},r:function(){if(l(),c){var t=r.u[p+1];t?t.r():r.d=1}c=1}}),d=0;t.ondata=function(e,i,o){if(e)r.ondata(e,i,o),r.terminate();else if(d+=i.length,f.push(i),o){var s=new n(16);ct(s,0,134695760),ct(s,4,t.crc),ct(s,8,d),ct(s,12,t.size),f.push(s),v.c=d,v.b=u+d+16,v.crc=t.crc,v.size=t.size,c&&v.r(),c=1}else c&&l()},this.u.push(v)}},t.prototype.end=function(){var t=this;2&this.d?this.ondata(I(4+8*(1&this.d),0,1),null,!0):(this.d?this.e():this.u.push({r:function(){1&t.d&&(t.u.splice(-1,1),t.e())},t:function(){}}),this.d=3)},t.prototype.e=function(){for(var t=0,r=0,e=0,i=0,o=this.u;i<o.length;i++)e+=46+(h=o[i]).f.length+un(h.extra)+(h.o?h.o.length:0);for(var s=new n(e+22),a=0,u=this.u;a<u.length;a++){var h;hn(s,t,h=u[a],h.f,h.u,-h.c-2,r,h.o),t+=46+h.f.length+un(h.extra)+(h.o?h.o.length:0),r+=h.b}fn(s,t,this.u.length,e,r),this.ondata(null,s,!0),this.d=2},t.prototype.terminate=function(){for(var t=0,n=this.u;t<n.length;t++)n[t].t();this.d=2},t}();function dn(t,r,e){e||(e=r,r={}),"function"!=typeof e&&I(7);var i={};Rt(t,"",i,r);var o=Object.keys(i),s=o.length,a=0,u=0,h=s,f=Array(s),l=[],c=function(){for(var t=0;t<l.length;++t)l[t]()},p=function(t,n){xn((function(){e(t,n)}))};xn((function(){p=e}));var v=function(){var t=new n(u+22),r=a,e=u-a;u=0;for(var i=0;i<h;++i){var o=f[i];try{var s=o.c.length;hn(t,u,o,o.f,o.u,s);var l=30+o.f.length+un(o.extra),c=u+l;t.set(o.c,c),hn(t,a,o,o.f,o.u,s,u,o.m),a+=16+l+(o.m?o.m.length:0),u=c+s}catch(t){return p(t,null)}}fn(t,a,f.length,e,r),p(null,t)};s||v();for(var d=function(t){var n=o[t],r=i[n],e=r[0],h=r[1],d=Y(),g=e.length;d.p(e);var y=nn(n),m=y.length,b=h.comment,w=b&&nn(b),x=w&&w.length,z=un(h.extra),k=0==h.level?0:8,M=function(r,e){if(r)c(),p(r,null);else{var i=e.length;f[t]=Q(h,{size:g,crc:d.d(),c:e,f:y,m:w,u:m!=n.length||w&&b.length!=x,compression:k}),a+=30+m+z+i,u+=76+2*(m+z)+(x||0)+i,--s||v()}};if(m>65535&&M(I(11,0,1),null),k)if(g<16e4)try{M(null,kt(e,h))}catch(t){M(t,null)}else l.push(zt(e,h,M));else M(null,e)},g=0;g<h;++g)d(g);return c}function gn(t,r){r||(r={});var e={},i=[];Rt(t,"",e,r);var o=0,s=0;for(var a in e){var u=e[a],h=u[0],f=u[1],l=0==f.level?0:8,c=(M=nn(a)).length,p=f.comment,v=p&&nn(p),d=v&&v.length,g=un(f.extra);c>65535&&I(11);var y=l?kt(h,f):h,m=y.length,b=Y();b.p(h),i.push(Q(f,{size:h.length,crc:b.d(),c:y,f:M,m:v,u:c!=a.length||v&&p.length!=d,o:o,compression:l})),o+=30+c+g+m,s+=76+2*(c+g)+(d||0)+m}for(var w=new n(s+22),x=o,z=s-o,k=0;k<i.length;++k){var M;hn(w,(M=i[k]).o,M,M.f,M.u,M.c.length);var S=30+M.f.length+un(M.extra);w.set(M.c,M.o+S),hn(w,o,M,M.f,M.u,M.c.length,M.o,M.m),o+=16+S+(M.m?M.m.length:0)}return fn(w,o,i.length,z,x),w}_e.Zip=vn,_e.zip=dn,_e.zipSync=gn;var yn=function(){function t(){}return t.prototype.push=function(t,n){this.ondata(null,t,n)},t.compression=0,t}();_e.UnzipPassThrough=yn;var mn=function(){function t(){var t=this;this.i=new Mt((function(n,r){t.ondata(null,n,r)}))}return t.prototype.push=function(t,n){try{this.i.push(t,n)}catch(t){this.ondata(t,null,n)}},t.compression=8,t}();_e.UnzipInflate=mn;var bn=function(){function t(t,n){var r=this;n<32e4?this.i=new Mt((function(t,n){r.ondata(null,t,n)})):(this.i=new St((function(t,n,e){r.ondata(t,n,e)})),this.terminate=this.i.terminate)}return t.prototype.push=function(t,n){this.i.terminate&&(t=D(t,0)),this.i.push(t,n)},t.compression=8,t}();_e.AsyncUnzipInflate=bn;var wn=function(){function t(t){this.onfile=t,this.k=[],this.o={0:yn},this.p=N}return t.prototype.push=function(t,r){var e=this;if(this.onfile||I(5),this.p||I(4),this.c>0){var i=Math.min(this.c,t.length),o=t.subarray(0,i);if(this.c-=i,this.d?this.d.push(o,!this.c):this.k[0].push(o),(t=t.subarray(i)).length)return this.push(t,r)}else{var s=0,a=0,u=void 0,h=void 0;this.p.length?t.length?((h=new n(this.p.length+t.length)).set(this.p),h.set(t,this.p.length)):h=this.p:h=t;for(var f=h.length,l=this.c,c=l&&this.d,p=function(){var t,n=ft(h,a);if(67324752==n){s=1,u=a,v.d=null,v.c=0;var r=ht(h,a+6),i=ht(h,a+8),o=2048&r,c=8&r,p=ht(h,a+26),d=ht(h,a+28);if(f>a+30+p+d){var g=[];v.k.unshift(g),s=2;var y,m=ft(h,a+18),b=ft(h,a+22),w=rn(h.subarray(a+30,a+=30+p),!o);4294967295==m?(t=c?[-2]:an(h,a),m=t[0],b=t[1]):c&&(m=-1),a+=d,v.c=m;var x={name:w,compression:i,start:function(){if(x.ondata||I(5),m){var t=e.o[i];t||x.ondata(I(14,"unknown compression type "+i,1),null,!1),(y=m<0?new t(w):new t(w,m,b)).ondata=function(t,n,r){x.ondata(t,n,r)};for(var n=0,r=g;n<r.length;n++)y.push(r[n],!1);e.k[0]==g&&e.c?e.d=y:y.push(N,!0)}else x.ondata(null,N,!0)},terminate:function(){y&&y.terminate&&y.terminate()}};m>=0&&(x.size=m,x.originalSize=b),v.onfile(x)}return"break"}if(l){if(134695760==n)return u=a+=12+(-2==l&&8),s=3,v.c=0,"break";if(33639248==n)return u=a-=4,s=3,v.c=0,"break"}},v=this;a<f-4&&"break"!==p();++a);if(this.p=N,l<0){var d=h.subarray(0,s?u-12-(-2==l&&8)-(134695760==ft(h,u-16)&&4):a);c?c.push(d,!!s):this.k[+(2==s)].push(d)}if(2&s)return this.push(h.subarray(a),r);this.p=h.subarray(a)}r&&(this.c&&I(13),this.p=null)},t.prototype.register=function(t){this.o[t.compression]=t},t}();_e.Unzip=wn;var xn="function"==typeof queueMicrotask?queueMicrotask:"function"==typeof setTimeout?setTimeout:function(t){t()};function zn(t,r,e){e||(e=r,r={}),"function"!=typeof e&&I(7);var i=[],o=function(){for(var t=0;t<i.length;++t)i[t]()},s={},a=function(t,n){xn((function(){e(t,n)}))};xn((function(){a=e}));for(var u=t.length-22;101010256!=ft(t,u);--u)if(!u||t.length-u>65558)return a(I(13,0,1),null),o;var h=ht(t,u+8);if(h){var f=h,l=ft(t,u+16),c=4294967295==l||65535==f;if(c){var p=ft(t,u-12);(c=101075792==ft(t,p))&&(f=h=ft(t,p+32),l=ft(t,p+48))}for(var v=r&&r.filter,d=function(r){var e=sn(t,l,c),u=e[0],f=e[1],p=e[2],d=e[3],g=e[4],y=on(t,e[5]);l=g;var m=function(t,n){t?(o(),a(t,null)):(n&&(s[d]=n),--h||a(null,s))};if(!v||v({name:d,size:f,originalSize:p,compression:u}))if(u)if(8==u){var b=t.subarray(y,y+f);if(p<524288||f>.8*p)try{m(null,Tt(b,{out:new n(p)}))}catch(t){m(t,null)}else i.push(At(b,{size:p},m))}else m(I(14,"unknown compression type "+u,1),null);else m(null,D(t,y,y+f));else m(null,null)},g=0;g<f;++g)d()}else a(null,{});return o}function kn(t,r){for(var e={},i=t.length-22;101010256!=ft(t,i);--i)(!i||t.length-i>65558)&&I(13);var o=ht(t,i+8);if(!o)return{};var s=ft(t,i+16),a=4294967295==s||65535==o;if(a){var u=ft(t,i-12);(a=101075792==ft(t,u))&&(o=ft(t,u+32),s=ft(t,u+48))}for(var h=r&&r.filter,f=0;f<o;++f){var l=sn(t,s,a),c=l[0],p=l[1],v=l[2],d=l[3],g=l[4],y=on(t,l[5]);s=g,h&&!h({name:d,size:p,originalSize:v,compression:c})||(c?8==c?e[d]=Tt(t.subarray(y,y+p),{out:new n(v)}):I(14,"unknown compression type "+c):e[d]=D(t,y,y+p))}return e}_e.unzip=zn,_e.unzipSync=kn;return _e});
;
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
const noun=(n,one,many=one+"s")=>n===1?one:many;
const pluralCount=(n,one,many)=>fmt(n)+" "+noun(n,one,many);
const outOf=(n,total)=>fmt(n)+" of "+fmt(total);
const englishList=new Intl.ListFormat("en",{style:"long",type:"conjunction"});
const jointLeaders=groups=>groups.filter(g=>g.length===groups[0].length);
const pct=x=>Number.isFinite(x)?decimal.format(x*100)+"%":"—";
const record=r=>r?[r.W,r.L,r.D].join("–"):"—";
const matchScore=m=>m.games?m.games.slice(0,m.games[2]>0?3:2).join("–"):"—";
const validRatio=e=>e.field&&e.place&&e.place<=e.field?e.place/e.field:null;
const esc=text=>String(text??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const date=x=>dt.format(new Date(x));
const month=x=>mt.format(new Date(x+"-01"));
const roundName=m=>m.roundLabel||"R"+fmt(m.round);
const series=matches=>record(count(matches));
const recordWords=r=>[pluralCount(r.W,"win"),pluralCount(r.L,"loss","losses"),pluralCount(r.D,"draw")].join(" · ");
function scorecardSource(p) {
  const sc=p.honors.scorecard;
  if (!sc.sample) return "There’s no match record for this season yet.";
  return (p.played.length?"Round results":"Published standings")+" from "+pluralCount(sc.events,"tournament")+" cover "+pluralCount(sc.sample,"match","matches")+".";
}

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
  return '<div class="run-list">'+matches.map(m=>'<span class="chip" data-result="'+esc(m.result)+'" title="'+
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

  add("year","Season overview","Your year in Riftbound",p.year,"competitive season",
    "You played in "+pluralCount(events,"tournament")+(p.days.length===1?" on "+date(p.days[0]):" between "+date(p.days[0])+" and "+date(lastOf(p.days)))+".",
    [[events,noun(events,"tournament")],[played,noun(played,"match","matches")+" with round results"],[p.legends.length,noun(p.legends.length,"Legend")+" in your results"]]);

  if(reported.events||played){
    const value=reported.events?reported:r;
    add("record","Match record","Your match record",record(value),reported.events?"wins · losses · draws in the standings":"wins · losses · draws in played rounds",
      reported.events?"Your record was "+record(value)+" in the published standings from "+pluralCount(reported.events,"tournament")+". Organizers may include byes or team results."+(played?" Your season card uses the individual rounds you played.":""):"You went "+record(value)+" in the individual rounds you played.",
      [[played?record(r):"—","record from individual rounds"],[p.matches.length?r.B:"—",noun(r.B,"bye")],[p.matches.length?r.ID:"—",noun(r.ID,"intentional draw")]],
      note("Individual match results are available for "+outOf(logs,events)+" "+noun(events,"tournament")+"."),"blue");
  }

  if(p.days.length){
    const byWeekday=groups(p.events,e=>wd.format(new Date(e.date)));
    const dates=[...p.dateBins].sort((a,b)=>a.label.localeCompare(b.label));
    const months=jointLeaders(p.dateBins),weekdays=jointLeaders(byWeekday);
    add("calendar","Tournament calendar","When you played",p.days.length,noun(p.days.length,"tournament start date"),
      "Each tournament counts on its start date, even if it ran for several days.",
      [[englishList.format(months.map(g=>month(g.label))),noun(months.length,"busiest month")],[englishList.format(weekdays.map(g=>g.label)),noun(weekdays.length,"busiest weekday")],...(p.longestBreak===null?[]:[[p.longestBreak,"longest gap (days)"]])],
      bars(dates,row=>month(row.label)),"lilac");
  }

  if(p.cities.length||p.countries.length||p.stores.length){
    const places=p.cities.length?p.cities:p.countries.length?p.countries:p.stores;
    const venues=jointLeaders(p.stores);
    add("travel","Locations","Where you played",places.length,p.cities.length?noun(places.length,"city","cities"):p.countries.length?noun(places.length,"country","countries"):noun(places.length,"venue"),
      "Your tournament results list "+englishList.format(places.map(g=>g.label))+".",
      [...(p.countries.length?[[p.countries.length,noun(p.countries.length,"country","countries")]]:[]),...(venues.length?[[englishList.format(venues.map(g=>g.label)),noun(venues.length,"most visited venue")]]:[])],
      p.countries.length?table(["Country","Tournaments"],p.countries.map(g=>[g.label,g.length])):"","green");
  }

  if(p.sets.length){
    const named=p.sets.reduce((sum,g)=>sum+g.length,0);
    add("sets","Sets","Your results by set",p.sets.length,noun(p.sets.length,"set")+" played","See your best finish and published match record for each set.",
      [[outOf(named,events),noun(events,"tournament")+" with a set listed"]],
      table(["Set","Tournaments","Published W–L–D","Best finish"],[...p.sets].sort((a,b)=>a.items[0].date.localeCompare(b.items[0].date)).map(g=>{
        const positions=g.items.map(e=>e.place).filter(Boolean),s=sumPublished(g.items);
        return [g.label,g.length,s.events?record(s):null,positions.length?"#"+fmt(Math.min(...positions)):null];
      })),"pink");
  }

  if(p.categories.length||p.formats.length){
    add("formats","Tournament types","The tournaments you entered",p.categories.length||p.formats.length,p.categories.length?noun(p.categories.length,"tournament category","tournament categories"):noun(p.formats.length,"format"),
      "Here’s how often you played each tournament type or format.",p.formats.map(g=>[g.length,g.label]),
      chips(p.categories.map(g=>g.label+" · "+g.length)),"blue");
  }

  if(p.legends.length){
    const lead=p.legends[0],known=p.legends.reduce((n,g)=>n+g.length,0);
    const tied=p.legends.filter(g=>g.length===lead.length);
    add("legend","Legends","The Legends you played",tied.length>1?tied.length:shortLegend(lead.label),tied.length>1?"Legends tied for most played":"most-played Legend",
      tied.length>1?"You brought "+englishList.format(tied.map(g=>shortLegend(g.label)))+" to "+pluralCount(lead.length,"tournament")+" each.":"You brought "+lead.label+" to "+outOf(lead.length,known)+" "+noun(known,"tournament")+" that listed your Legend.",
      [[p.legends.length,noun(p.legends.length,"different Legend")],[outOf(known,events),noun(events,"tournament")+" with a Legend listed"],[p.switches,noun(p.switches,"Legend change")+" between tournaments"]],
      table(["Legend","Tournaments","Published W–L–D","With a record"],p.legends.map(g=>{const s=sumPublished(g.items);return [g.label,g.length,s.events?record(s):null,outOf(s.events,g.length)];})),"pink");
  }

  if(p.scores.length){
    const wins=p.scores.filter(m=>m.result==="W");
    const a=wins.filter(m=>m.games[0]===2&&m.games[1]===0&&!(m.games[2]>0)).length;
    const b=wins.filter(m=>m.games[0]===2&&m.games[1]===1&&!(m.games[2]>0)).length;
    const one=wins.filter(m=>m.games[0]===1&&m.games[1]===0&&!(m.games[2]>0)).length;
    const common=jointLeaders(p.scoreRows);
    add("scores","Match scores","How your matches ended",a+" / "+b,"2–0 wins / 2–1 wins",
      "You won "+pluralCount(a,"match","matches")+" 2–0 and "+fmt(b)+" by a score of 2–1. "+(common.length===1?"Your most common score overall was "+common[0].label+".":englishList.format(common.map(g=>g.label))+" tied as your most common scores."),
      [[outOf(p.scores.length,played),noun(played,"match","matches")+" with a score"],[one,noun(one,"1–0 win")]],
      bars(p.scoreRows,g=>g.label),"green");
    add("games","Individual games","Your record in individual games",p.games.wins+"–"+p.games.losses,"games won · lost",
      "A match can last several games. These totals come from "+pluralCount(p.scores.length,"match score")+".",
      [[p.games.wins-p.games.losses,"games won minus games lost"],[p.games.knownDraws?p.games.draws:"—","games drawn"]],
      note("Draw counts are available for "+outOf(p.games.knownDraws,p.scores.length)+" "+noun(p.scores.length,"match score")+"."),"blue");
  }

  if(played){
    add("streak","Streaks","Your longest winning streak",p.streak.length,noun(p.streak.length,"match win")+" in a row",
      p.streak.length?"Your best run came at "+p.streak[0].event.title+".":"There are no wins in your numbered rounds.",
      [[p.unbeaten.length,"longest unbeaten streak"],[p.lossStreak.length,"longest losing streak"]],
      trail(p.streak.slice(0,20))+note("Each streak follows consecutive rounds in one stage of a tournament. A bye, an intentional draw or a missing round breaks the streak."),"gold");
    if(p.withinAfterLoss.length||p.bestRecovery){
      const c=p.bestRecovery,x=count(p.withinAfterLoss);
      add("recovery","Comebacks","How you bounced back",c?record(c.last):record(x),c?"record for the rest of the tournament":"record after a loss",
        c?"At "+c.event.title+", you were "+record(c.first)+" after round "+c.after+". You went "+record(c.last)+" from there.":"This is how you did in the next match you played after a loss at the same tournament.",
        [[x.W,noun(x.W,"win")+" after a loss"],[p.withinAfterLoss.length,noun(p.withinAfterLoss.length,"loss","losses")+" followed by another match"]],c?trail(c.event.matches):"","pink");
    }
    add("open-close","First and last matches","How you started and finished",outOf(p.closers.W,p.hasEnds),noun(p.hasEnds,"tournament")+" ended with a win",
      "We count the first and last match you played at each tournament with round results.",
      [[record(p.starters),"first-match record"],[record(p.closers),"last-match record"]],"","green");
  }

  if(best){
    const knownDay2=p.events.filter(e=>typeof e.qualifierDay2==="boolean");
    const top8=p.placements.filter(e=>e.field>=8&&e.place<=8).length;
    const wins=p.placements.filter(e=>e.place===1).length;
    add("finish","Best finish","Your highest finish","#"+fmt(best.place),"best solo finish",
      "You finished #"+fmt(best.place)+(validRatio(best)?" out of "+pluralCount(best.field,"player"):"")+" at "+best.title+".",
      [[wins,noun(wins,"tournament win")],[top8,noun(top8,"Top 8 finish","Top 8 finishes")],...(knownDay2.length?[[outOf(knownDay2.filter(e=>e.qualifierDay2).length,knownDay2.length),"Day 2 qualifications in reported results"]]:[])],
      note("Top 8 finishes count tournaments with at least eight players.")+(relative?note("By field size, your best finish was in the top "+pct(validRatio(relative))+" at "+relative.title+"."+(relative.fieldSource?" Field size is based on "+relative.fieldSource+".":"")):"")+
      table(["Tournament","Place","Field size","Top %"],p.placements.slice(0,10).map(e=>[e.title,"#"+fmt(e.place),e.field,pct(validRatio(e))])),"lilac");
  }

  if(p.honors.bestRC){
    const rc=p.honors.bestRC;
    add("championship","Best RC performance","Best RC performance","#"+fmt(rc.place),rc.field?"out of "+pluralCount(rc.field,"player"):"in the final standings",
      rc.title+" · "+date(rc.date),[],table(["Championship","Date","Place","Field size"],
        p.honors.championships.map(e=>[e.title,date(e.date),e.place && (!e.field || e.place<=e.field)?"#"+fmt(e.place):"—",e.field || "—"])),"gold");
  }

  if(bestRun){
    const swiss=[...bestRun.standings].reverse().find(s=>s.type?.toUpperCase().includes("SWISS"));
    const cut=bestRun.matches.filter(m=>m.type?.includes("ELIMINATION")&&isPlayed(m)),byes=count(bestRun.matches).B;
    add("run","Round by round","One tournament, round by round",bestRun.place?"#"+fmt(bestRun.place):series(bestRun.matches),bestRun.place?"tournament finish":"match record",
      "You went "+series(bestRun.matches)+" at "+bestRun.title+".",
      [...(swiss?.rank?[["#"+fmt(swiss.rank),"Swiss finish"]]:[]),...(cut.length?[[series(cut),"Top Cut record"]]:[]),[byes,noun(byes,"bye")]],
      trail(bestRun.matches)+table(["Round","Stage","Opponent","Result","Game score","Table"],bestRun.matches.map(m=>[roundName(m),m.phase,m.rival,outcomes[m.result],matchScore(m),m.table])),"gold");
  }

  if(p.byPhase.length){
    const total=p.byPhase.reduce((n,g)=>n+g.length,0);
    add("phases","Tournament stages","Your record by stage",total,noun(total,"match","matches")+" with a stage listed",
      p.byPhase.length>1?"Compare your wins, losses and draws in Swiss and Top Cut. The bars show how many matches you played in each stage.":"Your results list "+p.byPhase[0].label+" as the stage for "+pluralCount(total,"match","matches")+".",p.byPhase.map(g=>[series(g.items),g.label]),bars(p.byPhase,g=>g.label),"blue");
  }

  if(p.recordedTables.length){
    const top=p.recordedTables[0];
    add("tables","Table numbers","Your lowest table number",top.table,"lowest table number",
      "You played at table "+fmt(top.table)+" in "+roundName(top)+" at "+top.event.title+".",
      [[p.recordedTables.filter(m=>m.table<=10).length,"appearances at tables 1–10"],[p.recordedTables.length,noun(p.recordedTables.length,"match","matches")+" with a table number"]],
      table(["Tournament","Round","Table","Result"],p.recordedTables.slice(0,8).map(m=>[m.event.title,roundName(m),m.table,outcomes[m.result]])),"green");
  }

  if(p.rivals.length){
    const repeats=p.rivals.filter(g=>g.length>1),show=repeats.length?repeats:p.rivals;
    const frequent=jointLeaders(repeats);
    add("rivals","Opponents","Who you faced",p.rivals.length,noun(p.rivals.length,"opponent")+" listed",
      repeats.length?"You faced "+englishList.format(frequent.map(g=>g.label))+" "+pluralCount(repeats[0].length,"time")+(frequent.length>1?" each.":"."):"You met each listed opponent once.",
      [[repeats.length,noun(repeats.length,"opponent")+" you faced more than once"]],
      table(["Opponent","Matches","W–L–D"],show.slice(0,10).map(g=>[g.label,g.length,series(g.items)]))+
      note("We match opponents by player ID or tournament name within each source. The same player can appear separately across sources."),"pink");
  }

  if(p.rivalLegends.length){
    const lead=p.rivalLegends[0],tied=jointLeaders(p.rivalLegends);
    add("matchups","Opposing Legends","The Legends you faced",tied.length>1?tied.length:shortLegend(lead.label),tied.length>1?"Legends tied for most matches against you":"Legend you faced most",
      "You faced "+englishList.format(tied.map(g=>g.label))+" in "+pluralCount(lead.length,"match","matches")+(tied.length>1?" each.":"."),[[p.rivalLegends.length,noun(p.rivalLegends.length,"opposing Legend")],[p.mirrors.length,noun(p.mirrors.length,"mirror match","mirror matches")]],
      table(["Opposing Legend","Matches","W–L–D"],p.rivalLegends.slice(0,12).map(g=>[g.label,g.length,series(g.items)])),"blue");
  }

  if(p.mirrors.length){
    const stats=count(p.mirrors);
    add("mirrors","Mirror Match","Mirror Match",pct(rate(stats)),"mirror match win rate",
      "You won "+outOf(stats.W,p.mirrors.length)+" matches with the same Legend on both sides. Draws count towards the total.",
      [[p.mirrors.length,noun(p.mirrors.length,"mirror match","mirror matches")],[record(stats),"wins · losses · draws"]],
      table(["Tournament","Round","Your Legend","Opposing Legend","Result"],p.mirrors.map(m=>[m.event.title,roundName(m),m.ownDeck.name,m.rivalDeck.name,outcomes[m.result]])),"lilac");
  }

  if(p.rated.length){
    const recent=lastOf(p.rated);
    add("ratings","Player rating","Your latest rating",decimal.format(recent.rating),"latest reported rating","Your most recent rating comes from "+recent.title+".",
      [[p.rated.length,noun(p.rated.length,"tournament")+" with a rating update"]],
      table(["Tournament","Rating","Peak rating","Source"],p.rated.map(e=>[e.title,decimal.format(e.rating),e.peak==null?null:decimal.format(e.peak),e.ratingSource]))+
      note("Each source uses its own rating scale. Compare updates from the same source."),"lilac");
  }

  if(events)seasonExtras(p,add);
  return list;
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


;
"use strict";

const domainColors={Fury:"#a02730",Calm:"#166940",Mind:"#225da2",Body:"#9e481b",Chaos:"#663c9d",Order:"#886410"};
const foilHighlights={Fury:"#f2a0a5",Calm:"#96d9ae",Mind:"#90bff5",Body:"#efb18a",Chaos:"#c6a5ec",Order:"#ebd18b"};

function legendDomains(name,reported) {
  const key=name.toLowerCase().replace(/[^a-z0-9]/g,"");
  return cardLibrary.backdrops[key]?.domains || reported || [];
}

const badgeStyles={
  "rq-winner":{colors:["#bf8126","#f5c46b","#fff2b7","#e0a544","#f3ce79"],ink:"#39240a",shine:true},
  "rc-competitor":{label:"RC competitor",compact:"RC player",colors:["#79a8cc","#b9e8f4","#eefbff","#b5bee8","#cfdefa"],ink:"#172a40",shine:true},
  "rc-winner":{compact:"RC champ",colors:["#8ea2da","#e3d6ff","#fff4d0","#a7d6e8"],ink:"#242344",icon:"crown"},
  "regional-finalist":{compact:"Runner-up",colors:["#adbac8","#e2e8ee","#b6c4d2"],ink:"#202d3f",icon:"podium"},
  "regional-top-eight":{compact:"Top 8",colors:["#854a2d","#5a3223"],icon:"podium"},
  "local-champion":{compact:"Local champ",colors:["#793147","#582741"],icon:"crown"},
  "mirror-breaker":{compact:"Mirror wins",colors:["#285063","#54446e"],icon:"mirror"},
  "win-streak":{colors:["#8c3628","#663226"],icon:"flame"},
  "on-tour":{colors:["#166470","#214868"],icon:"compass"},
  "explorer":{compact:"Explorer",colors:["#533968","#462f6e"]},
  "top-eight":{compact:"Pro",colors:["#884550","#592d37"]},
  "rq-regular":{colors:["#875329","#5c3926"]},
  "local":{colors:["#206555","#204641"]},
  "rq-competitor":{compact:"RQ player",colors:["#315f76","#2a435f"]}
};
// Visible path bounds within the 18-unit icon artwork, before adding any label gap.
const badgeIcons={
  crown:{bounds:[1,2,16,15],path:"M1 4 L5.3 7.5 9 2 12.7 7.5 17 4 15 13 H3 Z M3 15 H15 V17 H3 Z"},
  podium:{bounds:[1,3,16,13],path:"M1 9 H5.5 V16 H1 Z M6.8 3 H11.2 V16 H6.8 Z M12.5 11 H17 V16 H12.5 Z"},
  mirror:{bounds:[1,2,16,14],path:"M6 2 11 9 6 16 1 9 Z M12 2 17 9 12 16 10.5 14 14 9 10.5 4 Z"},
  flame:{bounds:[2.1,1,14.983,16],path:"M10 1 Q11 6 14 8 Q15 6 15 5 Q20 13 13 16 Q15 12 10 9 Q10 12 7 14 Q6 15 7 17 Q0 15 3 9 Q4 7 6 6 Q5 9 7 9 Q11 6 10 1 Z"},
  compass:{bounds:[2.2,2.2,13.6,13.6],path:"M15.8 2.2 11.6 11.6 2.2 15.8 6.4 6.4 Z M7.2 7.2 4.8 13.2 10.8 10.8 Z"},
  sparkle:{bounds:[1,1,16,16],path:"M9 1 Q10 8 17 9 Q10 10 9 17 Q8 10 1 9 Q8 8 9 1 Z"}
};
function badgeStyle(tag) {
  let style=badgeStyles[tag.kind] || {colors:["#464853","#313845"]};
  if (tag.kind==="legend-main") {
    const colors=legendDomains(tag.legend,tag.domains).map(d=>domainColors[d]).filter(Boolean);
    style={colors:colors.length===2?colors:style.colors,compact:"Legend main"};
  }
  const label=style.label || tag.label;
  return {...style,label,compact:style.compact || label,ink:style.ink || "#fff"};
}

// Three awards give at most eight wordings to compare. Keep the Legend's name
// and as many full phrases as the row allows, in their original award order.
function tagPhrasesToShorten(options,overflow) {
  if (overflow<=.25) return [];
  let choices=[{shortened:[],saved:0,losesName:false}];
  for (const option of options) {
    if (option.saving<=0) continue;
    choices=choices.concat(choices.map(choice=>({
      shortened:[...choice.shortened,option],
      saved:choice.saved+option.saving,
      losesName:choice.losesName || option.main
    })));
  }
  const fits=choices.filter(choice=>choice.saved+.25>=overflow);
  if (!fits.length) return options.filter(option=>option.saving>0);
  fits.sort((a,b)=>a.losesName-b.losesName || a.shortened.length-b.shortened.length || a.saved-b.saved);
  return fits[0].shortened;
}

function cardFinishes(p) {
  const finishes=[];
  if(p.honors.bestRC)finishes.push({event:p.honors.bestRC,label:"Best RC performance"});
  if(p.honors.bestRQ)finishes.push({event:p.honors.bestRQ,label:"Best RQ finish"});
  return finishes;
}

function drawSeasonCard(p,s,art,emblem,{story=false}={}) {
  const canvas=document.createElement("canvas");
  canvas.width=story?1080:1290;
  canvas.height=story?1920:2256;
  const ctx=canvas.getContext("2d"), w=1000, h=canvas.height*w/canvas.width;
  ctx.scale(canvas.width/w,canvas.width/w);
  ctx.imageSmoothingQuality="high";
  ctx.textBaseline="top";
  const unit=12, pad=unit*5, span=w-2*pad;
  const metaSize=32, headerY=4*unit;
  const corner=28;
  const paper="#fff8e9", gold="#ffcf89", muted="#c4cbd0", base="#071421";
  const serif="Cinzel, Georgia, serif", sans="Barlow, Arial, sans-serif";
  function font(size,weight,family="Arial, sans-serif") { ctx.font=weight+" "+size+"px "+family; }
  function fittedSize(value,width,size,weight,family) {
    font(size,weight,family);
    const measured=ctx.measureText(value).width;
    return measured>width?size*width/measured:size;
  }
  function text(value,x,y,width,size,color=paper,weight=600,align="left",family="Arial, sans-serif") {
    size=fittedSize(value,width,size,weight,family);
    font(size,weight,family);
    ctx.fillStyle=color; ctx.textAlign=align;
    ctx.fillText(value,x,y);
    return size;
  }
  function fill(x,y,width,height,paint) {
    ctx.fillStyle=paint; ctx.fillRect(x,y,width,height);
  }
  function gradient(x1,y1,x2,y2,stops) {
    const g=ctx.createLinearGradient(x1,y1,x2,y2);
    for (const [at,color] of stops) g.addColorStop(at,color);
    return g;
  }
  function imageBox(img,x,y,width,height,cover=false,focus=[.5,.5]) {
    const scale=(cover?Math.max:Math.min)(width/img.naturalWidth,height/img.naturalHeight);
    const dw=img.naturalWidth*scale, dh=img.naturalHeight*scale;
    const top=(height-dh)*focus[1];
    ctx.save(); ctx.beginPath(); ctx.rect(x,y,width,height); ctx.clip();
    ctx.drawImage(img,x+(width-dw)*focus[0],y+top,dw,dh);
    ctx.restore();
    return Math.min(height,top+dh);
  }
  const tagFont=34, tagH=tagFont+2.5*unit, gap=unit, inset=2*unit;
  font(tagFont,700);
  const badges=s.tags.map(tag=>{
    const style=badgeStyle(tag);
    const markSpace=style.shine || style.icon?tagFont:0;
    const full=Math.ceil(ctx.measureText(style.label).width);
    const saving=full-Math.ceil(ctx.measureText(style.compact).width);
    return {style,label:style.label,width:full+2*inset+markSpace,markSpace,saving,main:tag.kind==="legend-main"};
  });
  const gaps=gap*Math.max(0,badges.length-1);
  let rowWidth=badges.reduce((sum,b)=>sum+b.width,gaps);
  for (const badge of tagPhrasesToShorten(badges,rowWidth-span)) {
    badge.label=badge.style.compact;
    badge.width-=badge.saving;
    rowWidth-=badge.saving;
  }

  function drawRecordBar(x,y,width,height){
    for (const [result,color] of [["W","#6cdfc4"],["L","#ff8a80"],["D","#b3bce0"]]) {
      const end=x+width*s.scorecard[result]/s.scorecard.sample;
      fill(Math.round(x),y,Math.round(end)-Math.round(x),height,color);
      x=end;
    }
  }

  function drawVerticalLayout(){
    let artEnd=1190;
    fill(0,0,w,h,base);
    if (art) {
      const focus=s.illustration.exportFocus || [.5,s.illustration.focusY ?? .4];
      artEnd=imageBox(art,0,0,w,artEnd,true,focus);
    } else {
      fill(0,0,w,artEnd,gradient(0,0,w,artEnd,[[0,"#293342"],[.56,"#435160"],[1,"#302b40"]]));
    }
    // Fade all the way to the same ink as the lower card before the crop ends.
    fill(0,0,w,artEnd,gradient(0,0,0,artEnd,[
      [0,"rgba(7,20,33,0)"],[.43,"rgba(7,20,33,0)"],
      [.68,"rgba(7,20,33,.68)"],[.80,"rgba(7,20,33,.89)"],
      [.95,"rgba(7,20,33,.98)"],[1,base]
    ]));
    if (!story) {
      const topEnd=248;
      fill(0,0,w,topEnd,gradient(0,0,0,topEnd,[
        [0,"rgba(9,13,22,.84)"],[.48,"rgba(9,13,22,.73)"],[.65,"rgba(9,13,22,.67)"],
        [.84,"rgba(9,13,22,.25)"],[1,"rgba(9,13,22,0)"]
      ]));
      const editionSize=48;
      text("Riftbound Wrapped "+p.year,pad,headerY,span,editionSize,paper,600,"left",serif);
      if (p.premierOnly) text("Premier",pad,headerY+editionSize+unit,span,metaSize,gold);
    }

    const finishes=cardFinishes(p);
    const resultSize=58;
    const finishH=finishes.length===2?resultSize+2*(unit+metaSize):finishes.length?resultSize+unit+metaSize:metaSize;
    const footerH=badges.length?tagH:metaSize;
    const tagY=h-headerY-footerH;
    const sectionGap=4*unit;
    const finishY=tagY-sectionGap-finishH;
    const panelBottom=finishY-sectionGap, panelH=306, panelY=panelBottom-panelH;

    // Keep the byline together at the foot of the illustration, including for long aliases.
    const nameSize=fittedSize(p.name,span,96,600,serif);
    const subtitleSize=fittedSize(s.title,span,Math.min(52,nameSize),600,serif);
    const subtitleY=panelY-2*unit-subtitleSize, nameY=subtitleY-unit/2-nameSize;
    text(p.name,pad,nameY,span,nameSize,paper,600,"left",serif);
    text(s.title,pad,subtitleY,span,subtitleSize,gold,600,"left",serif);

    const dividerX=pad+span*.39, gutter=span*.045;
    const rankW=dividerX-gutter-pad, rankX=pad+rankW/2;
    const rateX=dividerX+gutter, rateW=w-pad-rateX;
    const rule="#a094714f", padding=23;
    const labelSize=32, labelY=panelY+padding, bodyY=labelY+labelSize+unit;
    fill(pad,panelY,span,2,rule);
    fill(pad,panelBottom,span,2,rule);
    fill(dividerX-1,labelY,2,panelH-2*padding,rule);
    text("WRAPPED RANK",rankX,labelY,rankW,labelSize,gold,600,"center",sans);
    text("MATCH WIN RATE",rateX,labelY,rateW,labelSize,gold,600,"left",sans);
    const rankSize=50, rankY=panelBottom-padding-rankSize;
    if (emblem) imageBox(emblem,pad,bodyY,rankW,rankY-unit-bodyY);
    text(s.rank,rankX,emblem?rankY:(bodyY+rankY)/2,rankW,rankSize,paper,600,"center",serif);
    const rateSize=text(s.hasRate?s.rate:"—",rateX,bodyY,rateW,118,paper,600,"left",serif);
    const recordSize=38, recordY=bodyY+rateSize+unit/2;
    if (s.hasRate) {
      text(record(s.scorecard)+" W–L–D",rateX,recordY,rateW,recordSize,paper,400,"left",sans);
      const barY=recordY+recordSize+unit, barH=9;
      drawRecordBar(rateX,barY,rateW,barH);
    } else text("No match record listed",rateX,recordY,rateW,recordSize,muted,400,"left",sans);

    if (finishes.length===2) {
      const col=(span-gutter)/2;
      fill(pad+col+gutter/2,finishY,2,finishH,rule);
      finishes.forEach(({event,label},i)=>{
        const x=pad+i*(col+gutter);
        text(label,x,finishY,col,metaSize,gold,600,"left",sans);
        text(finishText(event),x,finishY+metaSize+unit,col,resultSize,paper,600,"left",serif);
        text(briefEvent(event),x,finishY+metaSize+resultSize+2*unit,col,metaSize,muted);
      });
    } else if (finishes.length) {
      const {event:finish,label:heading}=finishes[0];
      const placing=finishText(finish);
      font(metaSize,600,sans);
      const captionW=Math.ceil(ctx.measureText(heading).width);
      ctx.save(); ctx.textBaseline="middle";
      const mid=finishY+resultSize/2, between=1.5*unit;
      text(placing,pad,mid,span-captionW-between,resultSize,paper,600,"left",serif);
      const captionX=pad+ctx.measureText(placing).width+between;
      text(heading,captionX,mid,captionW,metaSize,gold,600,"left",sans);
      ctx.restore();
      text(finish.title,pad,finishY+resultSize+unit,span,metaSize,muted);
    } else text("No regional finish listed",pad,finishY,span,metaSize,muted);

    return tagY;
  }

  function sparkle(x,y,r) {
    ctx.beginPath(); ctx.moveTo(x,y-r); ctx.quadraticCurveTo(x+r*.16,y-r*.15,x+r,y);
    ctx.quadraticCurveTo(x+r*.16,y+r*.15,x,y+r); ctx.quadraticCurveTo(x-r*.16,y+r*.15,x-r,y);
    ctx.quadraticCurveTo(x-r*.16,y-r*.15,x,y-r); ctx.fill();
  }
  function drawBadge({style,label,markSpace},x,y,tw) {
    const ramp=style.colors.map((c,i)=>[i/(style.colors.length-1),c]);
    ctx.beginPath(); ctx.roundRect(x,y,tw,tagH,tagH/2);
    ctx.fillStyle=gradient(x,y+tagH,x+tw,y,ramp); ctx.fill();
    ctx.lineWidth=style.shine?2.5:1.5; ctx.strokeStyle=style.shine?"#fff8ddcc":"#ffffff55"; ctx.stroke();
    ctx.save();
    ctx.textAlign="left";
    ctx.textBaseline="alphabetic";
    font(fittedSize(label,tw-2*inset-markSpace,tagFont,700),700);
    const ink=ctx.measureText(label);
    const textWidth=ink.actualBoundingBoxLeft+ink.actualBoundingBoxRight;
    const icon=badgeIcons[style.icon], iconScale=tagFont*.79/18;
    const markWidth=style.shine?tagFont*.82:icon?icon.bounds[2]*iconScale:0;
    const markGap=markSpace?tagFont*.18:0;
    const start=x+(tw-textWidth-markWidth-markGap)/2, middle=y+tagH/2;
    if (style.shine) {
      const starX=start+markWidth*.45, starY=middle+markWidth*.05;
      ctx.fillStyle=style.ink;
      sparkle(starX,starY,markWidth*.45);
      ctx.fillStyle="#fff"; sparkle(starX,starY,markWidth*.29);
      sparkle(start+markWidth*.82,middle-markWidth*.32,markWidth*.18);
    } else if (icon) {
      const [left,top,,height]=icon.bounds;
      ctx.save();
      ctx.translate(start-left*iconScale,middle-(top+height/2)*iconScale);
      ctx.scale(iconScale,iconScale);
      ctx.fillStyle=style.ink; ctx.fill(new Path2D(icon.path),"evenodd");
      ctx.restore();
    }
    ctx.fillStyle=style.ink;
    ctx.fillText(label,start+markWidth+markGap+ink.actualBoundingBoxLeft,
      middle+(ink.actualBoundingBoxAscent-ink.actualBoundingBoxDescent)/2);
    ctx.restore();
  }
  ctx.save();
  ctx.beginPath(); ctx.roundRect(0,0,w,h,corner); ctx.clip();
  const tagY=drawVerticalLayout();
  if (badges.length) {
    const shrink=Math.min(1,(span-gaps)/(rowWidth-gaps));
    let x=pad;
    for (const badge of badges) {
      const width=badge.width*shrink;
      drawBadge(badge,x,tagY,width);
      x+=width+gap;
    }
  } else text(s.period,pad,tagY,span,metaSize,muted,500);
  ctx.restore();

  // A continuous tinted rim with two short reflections, baked into the PNG.
  const reported=p.legends[0]?.items.find(e=>e.deck?.domains?.length===2)?.deck.domains;
  const [a,b]=legendDomains(s.legend,reported);
  const darkA=domainColors[a] || "#56616e", darkB=domainColors[b] || "#656977";
  const lightA=foilHighlights[a] || "#b8c5ce", lightB=foilHighlights[b] || "#c6c7d0";
  const foil=gradient(0,0,w,h,[[0,lightA],[.12,darkA],[.24,lightA],[.27,"#eef1f4"],[.31,lightB],
    [.46,darkB],[.64,lightB],[.76,darkA],[.85,lightA],[.875,"#eff1ee"],[.90,lightB],[1,darkB]]);
  ctx.beginPath(); ctx.roundRect(5,5,w-10,h-10,corner-5);
  ctx.lineWidth=9; ctx.strokeStyle="#141a23"; ctx.stroke();
  ctx.lineWidth=5.5; ctx.strokeStyle=foil; ctx.stroke();
  // Only the raised inside edge catches these fine glints.
  ctx.beginPath(); ctx.roundRect(7.7,7.7,w-15.4,h-15.4,corner-7.7);
  ctx.strokeStyle=gradient(0,0,w,h,[[0,"#ffffff00"],[.21,"#ffffff00"],[.27,"#ffffffe0"],[.35,"#ffffff00"],
    [.81,"#ffffff00"],[.875,"#ffffffe0"],[.94,"#ffffff00"],[1,"#ffffff00"]]);
  ctx.lineWidth=1.5; ctx.stroke();
  return canvas;
}

;
"use strict";

// Lay out the same chapter in isolation at a fixed print size. Playback, timers and scroll position stay independent.
const printWidth=430, printHeight=752, printScale=3;
const printLayout=`
.print-root,#story.season-portrait,#story .reel{position:relative;display:block;box-sizing:border-box;margin:0;padding:0;width:430px;height:752px;max-width:none;max-height:none;min-height:0;border:0;border-radius:0;box-shadow:none;overflow:hidden}
#story .reel{container-type:size}
#story .chapter-scene{position:relative;width:100%;height:100%;overflow:hidden}
#story .print-folio{position:absolute;inset:12px 6% auto;display:flex;align-items:center;gap:12px;justify-content:space-between;color:#ffedc9;font:600 11px/1.2 Barlow,Arial,sans-serif;letter-spacing:.07em;text-transform:uppercase;border-bottom:1px solid #e8d3ad55;padding-bottom:5px;text-shadow:0 1px 3px #071421}
#story .print-folio b{min-width:0;text-align:right;white-space:nowrap;letter-spacing:.025em}
#story .print-folio span{flex:none}
#story [data-chapter="mirror"] .mirror-heading{padding-top:46px}
#story .atlas-page{padding-bottom:18px}
#story .passport-codes{color:#e5d4ac;font:600 17px/1.5 Barlow,sans-serif}
`;
const blobData=blob=>new Promise((resolve,reject)=>{
  const reader=new FileReader();
  reader.onload=()=>resolve(reader.result);
  reader.onerror=()=>reject(reader.error);
  reader.readAsDataURL(blob);
});
function encodedImage(canvas,type="image/png",quality){
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error("Image encoding failed")),type,quality));
}
function exportResource(src,cache){
  if(src.startsWith("data:"))return Promise.resolve(src);
  if(!cache.has(src))cache.set(src,fetch(src).then(r=>{
    if(!r.ok)throw Error("Story artwork unavailable");
    return r.blob();
  }).then(blobData).catch(error=>{cache.delete(src);throw error;}));
  return cache.get(src);
}
let printStyles;
async function getPrintStyles(){
  if(!printStyles)printStyles=(async()=>{
    // Keep the authored typography: CSSOM serialization can discard variable-based font shorthands.
    const styles=await Promise.all([...document.styleSheets].map(async sheet=>{
      if(!sheet.href)return sheet.ownerNode.textContent;
      const response=await fetch(sheet.href);if(!response.ok)throw Error("Story styles unavailable");
      return response.text();
    }));
    let css=styles.join("\n").replace(/:root\b/g,".print-root")+printLayout;
    const cache=new Map();
    const urls=[...new Set([...css.matchAll(/url\(["']?([^)"']+)["']?\)/g)].map(m=>m[1]).filter(x=>!x.startsWith("data:")&&!x.startsWith("#")))];
    for(const src of urls)css=css.replaceAll(src,await exportResource(src,cache));
    // The live measuring tree inherits the document fonts. Font faces in the SVG are embedded for export.
    const sheet=new CSSStyleSheet();sheet.replaceSync(css);
    return {css,sheet};
  })().catch(error=>{printStyles=null;throw error;});
  return printStyles;
}
async function embedSceneImages(scene,album){
  await Promise.all([...scene.querySelectorAll("img,svg image")].map(async img=>{
    const vector=img.localName==="image";
    let src=vector?img.getAttribute("href"):img.dataset.src||img.getAttribute("src");
    if(!src)return;
    const photo=img.closest(".community-print");
    if(photo){src=cardLibrary.story.photos[src.split("/").pop()];delete photo.dataset.unavailable;}
    img.setAttribute(vector?"href":"src",await exportResource(src,album.resources));
    img.removeAttribute("data-src");img.removeAttribute("loading");
  }));
  for(const anchor of scene.querySelectorAll("a[href]"))anchor.removeAttribute("href");
}
async function drawChapterPrint(album,item){
  const {css,sheet}=await getPrintStyles();
  const host=document.createElement("div");
  host.style.cssText="position:fixed;left:-2000px;top:0;width:430px;height:752px;pointer-events:none;";
  host.setAttribute("aria-hidden","true");host.inert=true;
  const shadow=host.attachShadow({mode:"open"});shadow.adoptedStyleSheets=[sheet];
  const root=document.createElement("div");root.className="print-root";
  const story=document.createElement("div");story.id="story";story.className="season-portrait";
  const reel=document.createElement("div");reel.className="reel";
  const scene=item.scene.cloneNode(true), c=item.chapter;
  scene.hidden=false;scene.dataset.reveal="read";scene.removeAttribute("style");
  for(const node of scene.querySelectorAll(".roulette-window,.pin-pulse"))node.remove();
  for(const node of scene.querySelectorAll("[data-beat]"))node.removeAttribute("data-beat");
  if(c.id==="circuit"){
    fillMapPage(scene,c,c.trail.stops.length);
    scene.querySelector(".atlas-nav").remove();
    if(passportPages(c.trail)>1){
      const codes=document.createElement("p");codes.className="passport-codes";
      codes.textContent=c.trail.countries.map(country=>country.value).join(" · ");
      scene.querySelector(".passport-stamps").replaceWith(codes);
    }
  }
  await embedSceneImages(scene,album);
  reel.append(scene);
  if(c.id!=="opening"){
    const folio=document.createElement("div");folio.className="print-folio";
    const edition=document.createElement("span"),player=document.createElement("b");
    edition.textContent="Riftbound Wrapped · "+album.player.year;
    player.className="fit-name";player.textContent=album.player.name;folio.append(edition,player);reel.append(folio);
  }
  story.append(reel);root.append(story);shadow.append(root);document.body.append(host);
  try{
    await Promise.all([...scene.querySelectorAll("img")].map(img=>img.decode()));
    fitNames(root);
    if(c.id==="circuit")fitTrailCamera(scene,c.trail.frame);
    const style=document.createElement("style");style.textContent=css;
    const serialize=new XMLSerializer();
    root.style.transform="scale("+printScale+")";root.style.transformOrigin="top left";
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1290" height="2256"><foreignObject width="1290" height="2256">'+
      serialize.serializeToString(root).replace(/^(<div[^>]*>)/,(_,tag)=>tag+serialize.serializeToString(style))+'</foreignObject></svg>';
    const img=await socialImage("data:image/svg+xml;charset=utf-8,"+encodeURIComponent(svg));
    const canvas=document.createElement("canvas");canvas.width=printWidth*printScale;canvas.height=printHeight*printScale;
    const ctx=canvas.getContext("2d");
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    // WebKit can decode the outer SVG before it paints its nested photos and fonts.
    // A paint pass warms those resources before the full-resolution raster is committed.
    await new Promise(resolve=>setTimeout(resolve,90));
    ctx.drawImage(img,0,0,canvas.width,canvas.height);
    return canvas;
  }finally{host.remove();}
}

;
"use strict";

// The preview and download use the same PNG.
async function socialImage(src) {
  if (!src) return null;
  const image=new Image();
  image.src=src;
  await image.decode();
  return image;
}

let socialSeason;
function seasonPngName(player) {
  return player.name.replace(/[^\p{L}\p{N}]+/gu,"-")+"-Wrapped-"+player.year+(player.premierOnly?"-Premier":"")+".png";
}
function cardDescription(player,s) {
  const finishes=cardFinishes(player);
  return ["Riftbound Wrapped "+player.year+(player.premierOnly?" · Premier season":""),player.name+", "+s.title,
    "Wrapped Rank: "+s.rank,s.hasRate?"Match Win Rate: "+s.rate+", "+s.scoreLabel:"Match Win Rate unavailable",
    ...(finishes.length?finishes.map(({event,label})=>label+", "+finishText(event)+" at "+event.title):["No regional finish listed"]),...(s.tags.length?s.tags.map(t=>t.label):[s.period])].join(". ")+".";
}


function storyImageDescription(c,p){
  if(c.id==="opening")return p.name+" · "+c.count+" tournaments · "+c.opponents+" opponents on record";
  if(c.id==="circuit")return "Tournament passport · "+c.trail.countries.map(country=>country.label).join(", ");
  return [c.title,c.value,c.unit,c.context].filter(Boolean).join(". ");
}

function makeGalleryTile(item,choose){
  const button=document.createElement("button");button.type="button";button.className="gallery-tile";
  const image=new Image();image.alt="";image.width=93;image.height=163;image.hidden=true;
  const label=document.createElement("span");label.textContent=item.label;
  button.replaceChildren(image,label);button.setAttribute("aria-label",item.label);button.title=item.label;
  button.onclick=()=>choose(item);
  return button;
}
function releaseStoryGallery(){
  if(socialSeason){
    socialSeason.videoJob?.abort();
    if(socialSeason.videoUrl)URL.revokeObjectURL(socialSeason.videoUrl);
    for(const item of socialSeason.items){
      if(item.url)URL.revokeObjectURL(item.url);
      if(item.thumb)URL.revokeObjectURL(item.thumb);
    }
    if($("share-dialog").open)$("share-dialog").close();
    socialSeason=null;
  }
}
function setSocialSeason(player,summary){
  releaseStoryGallery();
  const stem=seasonPngName(player).slice(0,-4);
  const labels={opening:"Opening",identity:"Legend pool",circuit:"Passport",matchup:"Best matchup",mirror:"Mirror match",
    "tough-legend":"Tough matchup",nemesis:"Rival",streak:"Win streak",finish:"Best finish",regional:"Best RC",
    calendar:"Calendar",home:"Home venue",scorecard:"Match record",final:"Season card"};
  const items=cards.map((c,index)=>({
    chapter:c,scene:sceneCache.get(index),label:labels[c.id]||c.kicker,
    description:c.id==="final"?cardDescription(player,summary):storyImageDescription(c,player),
    filename:String(index+1).padStart(2,"0")+"-"+c.id,stem
  }));
  const cover=items.at(-1),album={player,summary,items,cover,current:cover,resources:new Map(),selected:new Set(),stem};
  for(const id of ["opening","identity",cover.chapter.highlightId,"final"]){
    const item=items.find(i=>i.chapter.id===id);if(item)album.selected.add(item);
  }
  socialSeason=album;
  $("video-export").hidden=true;
  $("video-save").removeAttribute("href");
  $("gallery-video").disabled=false;
  $("gallery-count").textContent=items.length+" photos";
  $("gallery-status").textContent="";
  $("gallery-thumbs").replaceChildren(...items.map(item=>{
    item.tile=makeGalleryTile(item,selected=>showGalleryImage(album,selected));
    return item.tile;
  }));
  showGalleryImage(album,cover);
  buildAlbum(album);
}
function showGalleryImage(album,item){
  album.current=item;
  const image=$("card-image"), link=$("card-download"), loading=$("card-loading");
  image.hidden=link.hidden=!item.url;loading.hidden=!!item.url;
  $("card-retry").hidden=!item.failed;
  loading.firstElementChild.textContent=item.failed?"This image couldn’t load.":"Preparing image…";
  $("gallery-caption").textContent=item.label;
  if(item.url){
    image.alt=item.description;image.src=link.href=item.url;
    link.download=item===album.cover?seasonPngName(album.player):item.stem+"-"+item.filename+".png";
  }else{image.removeAttribute("src");image.alt="";link.removeAttribute("href");}
  for(const entry of album.items)entry.tile.setAttribute("aria-pressed",String(entry===item));
}
async function seasonCover(album){
  const s=album.summary;
  const [art,emblem]=await Promise.all([socialImage(s.illustration?.src),socialImage(s.emblem)]);
  return drawSeasonCard(album.player,s,art,emblem);
}
async function buildAlbum(album){
  if(album.building)return;
  album.building=true;
  $("gallery-download").disabled=$("gallery-share").disabled=true;
  $("gallery-status").textContent="";
  $("gallery-count").textContent="Preparing…";
  try{
    await Promise.all([document.fonts.load("600 32px Cinzel"),document.fonts.load("400 32px Barlow")].map(font=>font.catch(()=>[])));
    for(const item of [album.cover,...album.items.filter(i=>i!==album.cover)]){
      if(album!==socialSeason)return;
      if(item.url)continue;
      try{
        item.failed=false;
        const canvas=item===album.cover?await seasonCover(album):await drawChapterPrint(album,item);
        if(album!==socialSeason)return;
        const mini=document.createElement("canvas");mini.width=150;mini.height=262;
        mini.getContext("2d").drawImage(canvas,0,0,mini.width,mini.height);
        const [png,jpeg,thumb]=await Promise.all([encodedImage(canvas),encodedImage(canvas,"image/jpeg",.92),encodedImage(mini,"image/jpeg",.83)]);
        if(album!==socialSeason)return;
        item.png=png;item.photo=new File([jpeg],item.filename+".jpg",{type:"image/jpeg"});
        item.url=URL.createObjectURL(png);item.thumb=URL.createObjectURL(thumb);
        item.tile.firstElementChild.src=item.thumb;item.tile.firstElementChild.hidden=false;
        canvas.width=mini.width=1;
      }catch(error){item.failed=true;console.error("Story image:",item.chapter.id,error);}
      if(album!==socialSeason)return;
      if(album.current===item)showGalleryImage(album,item);
      await new Promise(resolve=>setTimeout(resolve,0));
    }
  }finally{
    album.building=false;
    if(album===socialSeason){
      $("gallery-count").textContent=album.items.length+" photos";
      const missing=album.items.filter(item=>!item.url);
      $("gallery-share").disabled=!album.items.some(item=>item.url);
      $("gallery-download").disabled=false;
      $("gallery-download").textContent=missing.length?"Retry missing images":"Download all (.zip)";
      $("gallery-status").textContent=missing.length?"Some images couldn’t be prepared.":"";
    }
  }
}
async function savePhotoZip(album,items,forX){
  const entries={};
  for(const item of items){
    const blob=forX?item.photo:item.png;
    entries[item.filename+(forX?".jpg":".png")]=new Uint8Array(await blob.arrayBuffer());
  }
  if(album!==socialSeason)return;
  const url=URL.createObjectURL(new Blob([fflate.zipSync(entries,{level:0})],{type:"application/zip"}));
  const link=document.createElement("a");link.href=url;link.download=album.stem+(forX?"-X-photos":"-Stories")+".zip";
  document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
$("card-retry").onclick=()=>buildAlbum(socialSeason);
$("gallery-download").onclick=async()=>{
  const album=socialSeason;
  if(album.items.some(i=>!i.url)){buildAlbum(album);return;}
  const button=$("gallery-download");button.disabled=true;
  try{await savePhotoZip(album,album.items,false);}
  catch{$("gallery-status").textContent="Download failed. Please try again.";}
  finally{if(socialSeason===album)button.disabled=false;}
};

function selectedItems(album){return album.items.filter(i=>album.selected.has(i)&&i.url);}
function supportsPhotoShare(items){
  try{return !!(items.length && navigator.canShare?.({files:items.map(item=>item.photo)}) && navigator.share);}
  catch{return false;}
}
function updatePhotoChoices(album){
  const items=selectedItems(album);
  for(const item of album.items){
    const picked=items.includes(item);
    item.choice.setAttribute("aria-pressed",String(picked));
    item.choice.disabled=!item.url || (!picked && items.length>=4);
    item.choice.dataset.order=picked?String(items.indexOf(item)+1):"";
  }
  $("share-count").textContent=items.length+" of 4 selected";
  $("share-files").disabled=!items.length;
  $("share-files").textContent=supportsPhotoShare(items)&&!album.manualShare?"Share photos…":"Download photos for X";
  $("share-status").textContent="";
  $("share-compose").hidden=true;
}
$("gallery-share").onclick=()=>{
  const album=socialSeason;
  $("share-choices").replaceChildren(...album.items.map(item=>{
    item.choice=makeGalleryTile(item,chosen=>{
      if(album.selected.has(chosen))album.selected.delete(chosen);else if(selectedItems(album).length<4)album.selected.add(chosen);
      updatePhotoChoices(album);
    });
    if(item.thumb){item.choice.firstElementChild.src=item.thumb;item.choice.firstElementChild.hidden=false;}
    return item.choice;
  }));
  updatePhotoChoices(album);$("share-dialog").showModal();
};
$("share-files").onclick=async()=>{
  const album=socialSeason,items=selectedItems(album);
  if(!items.length)return;
  const button=$("share-files");button.disabled=true;
  try{
    if(!album.manualShare && supportsPhotoShare(items)){
      try{await navigator.share({files:items.map(i=>i.photo)});return;}
      catch(error){if(error.name==="AbortError")return;album.manualShare=true;}
    }
    await savePhotoZip(album,items,true);
    if(album!==socialSeason)return;
    const url=new URL("https://x.com/intent/tweet");
    url.searchParams.set("text","My Riftbound Wrapped "+album.player.year);
    if(album.player.key!=="import" && location.protocol==="https:" && location.hostname==="jdmetal.github.io"){
      const galleryLink=new URL(location.href);galleryLink.searchParams.set("card","1");
      url.searchParams.set("url",galleryLink.href);
    }
    $("share-compose").href=url.href;$("share-compose").hidden=false;
    $("share-status").textContent="Unzip the photos, then attach them in numbered order on X.";
  }catch{if(socialSeason===album)$("share-status").textContent="Download failed. Please try again.";}
  finally{if(socialSeason===album)button.disabled=false;}
};

$("gallery-thumbs").addEventListener("keydown",event=>{
  const delta={ArrowLeft:-1,ArrowRight:1};
  if(!Object.hasOwn(delta,event.key))return;
  const album=socialSeason,buttons=[...$("gallery-thumbs").children],index=buttons.indexOf(event.target);
  if(index<0)return;
  event.preventDefault();
  const next=album.items[(index+delta[event.key]+buttons.length)%buttons.length];
  showGalleryImage(album,next);next.tile.focus();
});
let galleryTouch;
$("season-card").addEventListener("touchstart",event=>{
  galleryTouch=event.touches.length===1?event.touches[0]:null;
},{passive:true});
$("season-card").addEventListener("touchend",event=>{
  if(!galleryTouch)return;
  const point=event.changedTouches[0],dx=point.clientX-galleryTouch.clientX,dy=point.clientY-galleryTouch.clientY;galleryTouch=null;
  if(Math.abs(dx)<40||Math.abs(dx)<Math.abs(dy)*1.5)return;
  const album=socialSeason,items=album.items,index=items.indexOf(album.current);
  const next=items[(index+(dx<0?1:-1)+items.length)%items.length];
  showGalleryImage(album,next);
  next.tile.scrollIntoView({block:"nearest",inline:"nearest"});
},{passive:true});
$("season-card").addEventListener("touchcancel",()=>{galleryTouch=null;});

;
"use strict";

const movieWidth=720, movieHeight=1280, movieFPS=20;
const turnDuration=360;
let movieStyles;

async function getMovieStyles(){
  if(!movieStyles){
    const {css}=await getPrintStyles();
    // The exported movie has its own clock, independent of the viewer’s playback preferences.
    const rules=css.replace(/@media\s*\(prefers-reduced-motion:\s*reduce\)/g,"@media not all").replace(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/g,"@media all")+
      `\n.print-root,#story.season-portrait,#story .reel{height:${printWidth*movieHeight/movieWidth}px}
      #story .atlas-page{padding-bottom:18px}
      #story .chapter-scene,#story .chapter-scene *{animation-play-state:paused!important}`;
    const sheet=new CSSStyleSheet();sheet.replaceSync(rules);
    movieStyles={rules,sheet};
  }
  return movieStyles;
}

function moviePages(album){
  return album.items.flatMap(item=>{
    const c=item.chapter, count=c.id==="circuit"?mapPages(c.trail):1;
    return Array.from({length:count},(_,page)=>({item,page,duration:storyPageDuration(c,item.scene,page)}));
  });
}

// Sample the authored CSS keyframes at export time, including animations on pseudo-elements.
function freezeMovieAnimations(scene){
  let rules="";
  const ranges=[];
  for(const [index,el] of [...scene.querySelectorAll("*")].entries()){
    for(const pseudo of ["","::before","::after"]){
      const style=getComputedStyle(el,pseudo||null);
      if(style.animationName==="none" || !style.animationName)continue;
      const delays=style.animationDelay.split(",").map(parseFloat);
      const durations=style.animationDuration.split(",").map(parseFloat);
      const repeats=style.animationIterationCount.split(",").map(n=>n.trim()==="infinite"?Infinity:Number(n));
      const names=style.animationName.split(",");
      const offsets=names.map((name,i)=>{
        const start=delays[i%delays.length]*1000;
        ranges.push([start,start+1000*durations[i%durations.length]*repeats[i%repeats.length]]);
        return "calc("+start+"ms - var(--video-clock))";
      });
      el.dataset.movieElement=index;
      rules+='#story [data-movie-element="'+index+'"]'+pseudo+'{animation-delay:'+offsets.join(",")+'!important;animation-play-state:paused!important}\n';
    }
  }
  return {rules,ranges};
}

function movieFrameURL(root){
  const xml=new XMLSerializer().serializeToString(root);
  const marker="var(--sampled-movie-time)",index=xml.indexOf(marker);
  const before=xml.slice(0,index),after=xml.slice(index+marker.length);
  const prefix="data:image/svg+xml;charset=utf-8,"+encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="'+movieWidth+'" height="'+movieHeight+'"><foreignObject width="100%" height="100%">'+before);
  const [body,remainder]=after.split("<!--movie-reel-->");
  const middle=encodeURIComponent(body),suffix=encodeURIComponent((remainder||"")+"</foreignObject></svg>");
  return (at,slots="")=>prefix+at+"ms"+middle+slots+suffix;
}

// Layout only the prints crossing the reel window, keeping the track’s original spacing and spin.
function movieReel(track){
  const spin=getComputedStyle(track),windowStyle=getComputedStyle(track.parentElement);
  const duration=parseFloat(spin.animationDuration)*1000;
  const clock=new Animation(new KeyframeEffect(null,[],{duration,easing:spin.animationTimingFunction,fill:"both"}));
  const prints=[...track.children],serializer=new XMLSerializer();
  track.replaceChildren(document.createComment("movie-reel"));
  return {end:parseFloat(windowStyle.animationDuration)*1000,slots(at){
    clock.currentTime=at;
    const center=clock.effect.getComputedTiming().progress*(prints.length-1);
    const first=Math.max(0,Math.floor(center)-2),last=Math.min(prints.length-1,Math.ceil(center)+2);
    let html=first?'<span style="flex:none;width:'+(first*37-3)+'cqw"></span>':"";
    for(let i=first;i<=last;i++){
      poseLegendPrint(prints[i],i-center);
      html+=serializer.serializeToString(prints[i]);
    }
    return encodeURIComponent(html);
  }};
}

async function moviePageRenderer(album,item,page,signal){
  const c=item.chapter;
  if(c.id==="final"){
    const {summary:s,player}=album;
    const [art,emblem]=await Promise.all([socialImage(s.illustration?.src),socialImage(s.emblem)]);
    const poster=drawSeasonCard(player,s,art,emblem,{story:true});
    return {ranges:[],draw:ctx=>ctx.drawImage(poster,0,0,movieWidth,movieHeight)};
  }
  const {rules,sheet}=await getMovieStyles();
  const host=document.createElement("div");
  host.inert=true;host.setAttribute("aria-hidden","true");host.style.cssText="position:fixed;left:-2000px;top:0;pointer-events:none";
  const shadow=host.attachShadow({mode:"open"});shadow.adoptedStyleSheets=[sheet];
  const root=document.createElement("div");root.className="print-root";
  const story=document.createElement("div");story.id="story";story.className="season-portrait";
  const reel=document.createElement("div");reel.className="reel";
  const scene=item.scene.cloneNode(true);
  scene.hidden=false;scene.removeAttribute("style");scene.dataset.reveal="paused";
  if(c.id==="circuit"){
    fillMapPage(scene,c,page);
    scene.querySelector(".atlas-nav").remove();
  }
  await embedSceneImages(scene,album);
  if(c.id==="identity" && scene.querySelector(".roulette-track")){
    scene.style.setProperty("--legend-sheet",'url("'+await exportResource(cardLibrary.story.reel,album.resources)+'")');
    const slots=scene.querySelectorAll(".reel-print");
    for(const slot of slots){
      const src=slot.style.backgroundImage.match(/^url\(["']?(.*?)["']?\)$/)?.[1];
      if(src)slot.style.backgroundImage='url("'+await exportResource(src,album.resources)+'")';
      slot.style.removeProperty("--shade");slot.style.removeProperty("transform");
    }
    const winner=scene.querySelector(".winner-print img");
    const last=slots[slots.length-1];
    last.style.backgroundImage='url("'+winner.src+'")';
    last.style.backgroundSize="cover";last.style.backgroundPosition=winner.style.objectPosition;
  }
  signal.throwIfAborted();
  reel.append(scene);story.append(reel);root.append(story);shadow.append(root);document.body.append(host);
  try{
    await Promise.all([...scene.querySelectorAll("img")].map(img=>img.decode()));
    fitNames(root);
    let flightRules="",flightDuration=0;
    if(c.id==="circuit"){
      if(page)fitTrailCamera(scene,pageFrame(c.trail,page-1));
      fitTrailCamera(scene,pageFrame(c.trail,page),!!page,true);
      const flight=scene.querySelector(".map-camera").getAnimations()[0];
      if(flight){
        const {duration,easing}=flight.effect.getTiming();
        const keys=flight.effect.getKeyframes().map(k=>k.computedOffset*100+"%{transform:"+k.transform+";--atlas-zoom:"+k["--atlas-zoom"]+"}");
        flightRules="@keyframes movie-flight{"+keys.join("")+"}#story .map-camera{animation:movie-flight "+duration+"ms "+easing+" both paused;animation-delay:calc(0ms - var(--video-clock))}";
        flightDuration=duration;flight.cancel();
      }
    }
    const motion=freezeMovieAnimations(scene);
    if(flightDuration)motion.ranges.push([0,flightDuration]);
    root.style.transform="scale("+movieWidth/printWidth+")";root.style.transformOrigin="top left";
    const track=scene.querySelector(".roulette-track");
    const spin=track?movieReel(track):null;
    root.remove(); // The serialized stylesheet belongs to the SVG, outside the live page.
    const style=document.createElement("style");style.textContent=rules+motion.rules+flightRules;root.prepend(style);
    // Encode the self-contained document once. Only the clock changes for each sampled frame.
    root.style.setProperty("--video-clock","var(--sampled-movie-time)");
    const frameURL=movieFrameURL(root);
    let settledURL=frameURL;
    if(spin){
      track.parentElement.remove();scene.style.removeProperty("--legend-sheet");
      settledURL=movieFrameURL(root);
    }
    return {ranges:motion.ranges,async draw(ctx,at){
      const src=spin && at<spin.end?frameURL(at,spin.slots(at)):settledURL(at);
      const image=await socialImage(src);
      ctx.drawImage(image,0,0);
      // WebKit's first SVG paint starts decoding nested illustrations.
      if(/AppleWebKit/.test(navigator.userAgent) && !/Chrom(?:e|ium)/.test(navigator.userAgent)){
        await new Promise(resolve=>setTimeout(resolve,80));
        ctx.drawImage(image,0,0);
      }
    }};
  }finally{host.remove();}
}

let movieWritersReady;
async function loadMovieWriters(){
  if(globalThis.WebMWriter && globalThis.Mp4Muxer)return;
  if(!movieWritersReady)movieWritersReady=new Promise((resolve,reject)=>{
    const script=document.createElement("script");script.src=document.querySelector('meta[name="video-writers"]').content;
    script.onload=resolve;
    script.onerror=()=>{script.remove();movieWritersReady=null;reject(Error("Video encoder unavailable"));};
    document.head.append(script);
  });
  return movieWritersReady;
}

// Some H.264 encoders include a second NAL header in their MP4 configuration record.
// Use the original length-prefixed SPS/PPS carried by that keyframe for portable playback.
function movieChunkMetadata(chunk,meta){
  const description=meta?.decoderConfig?.description;
  if(!description || chunk.type!=="key")return meta;
  const config=new Uint8Array(description);
  if(config[8]!==0x67 || config[9]!==0x67 || config[10]!==config[1])return meta;
  const bytes=new Uint8Array(chunk.byteLength);chunk.copyTo(bytes);
  const view=new DataView(bytes.buffer);
  let sps,pps;
  for(let i=0;i+4<=bytes.length;){
    const size=view.getUint32(i);i+=4;
    if(!size || size>bytes.length-i)break;
    const type=bytes[i]&31;
    if(type===7)sps=bytes.subarray(i,i+size);
    if(type===8)pps=bytes.subarray(i,i+size);
    if(sps && pps)break;
    i+=size;
  }
  if(!sps || !pps || sps.length>65535 || pps.length>65535)return meta;
  const record=Uint8Array.of(1,sps[1],sps[2],sps[3],255,225,sps.length>>8,sps.length&255,...sps,1,pps.length>>8,pps.length&255,...pps);
  return {...meta,decoderConfig:{...meta.decoderConfig,description:record}};
}

async function movieWriter(forceWebM){
  await loadMovieWriters();
  if(!forceWebM && globalThis.VideoEncoder && globalThis.VideoFrame){
    const config={codec:"avc1.42001f",width:movieWidth,height:movieHeight,bitrate:3_200_000,framerate:movieFPS,latencyMode:"realtime",avc:{format:"avc"}};
    if(await VideoEncoder.isConfigSupported(config).then(result=>result.supported).catch(()=>false)){
      const target=new Mp4Muxer.ArrayBufferTarget();
      const muxer=new Mp4Muxer.Muxer({target,video:{codec:"avc",width:movieWidth,height:movieHeight},fastStart:"in-memory"});
      let failed;
      const encoder=new VideoEncoder({output:(chunk,meta)=>{
        try{muxer.addVideoChunk(chunk,movieChunkMetadata(chunk,meta));}catch(error){failed=error;}
      },error:error=>{failed=error;}});
      try{
        encoder.configure(config);
        return {ext:"mp4",async add(canvas,start,duration,keyFrame){
          if(failed)throw failed;
          const frame=new VideoFrame(canvas,{timestamp:Math.round(start*1000),duration:Math.round(duration*1000)});
          try{encoder.encode(frame,{keyFrame});}finally{frame.close();}
          if(encoder.encodeQueueSize>=6 || start===0)await encoder.flush();
          if(failed)throw failed;
        },async finish(){
          await encoder.flush();if(failed)throw failed;muxer.finalize();
          return new Blob([target.buffer],{type:"video/mp4"});
        },close(){if(encoder.state!=="closed")encoder.close();}};
      }catch{if(encoder.state!=="closed")encoder.close();}
    }
  }
  const writer=new WebMWriter({quality:.89,frameRate:movieFPS});
  return {ext:"webm",add(canvas,start,duration){writer.addFrame(canvas,duration);},finish:()=>writer.complete(),close(){}};
}

function nextMovieTime(at,duration,ranges){
  // Variable frame durations keep still reading time intact without re-encoding identical frames.
  const next=at+1000/movieFPS;
  let time=duration;
  for(const [start,end] of ranges){
    if(end<=at)continue;
    time=Math.min(time,start>at?start:Math.min(next,end));
  }
  return Math.min(duration,Math.max(at+1,Math.round(time)));
}

async function renderStoryMovie(album,signal,onProgress){
  const canvas=document.createElement("canvas");canvas.width=movieWidth;canvas.height=movieHeight;
  const ctx=canvas.getContext("2d",{alpha:false});
  const previous=document.createElement("canvas");previous.width=movieWidth;previous.height=movieHeight;
  const prior=previous.getContext("2d",{alpha:false});
  let writer=await movieWriter(album.forceWebM);
  const pages=moviePages(album),total=pages.reduce((ms,p)=>ms+p.duration,0);
  let elapsed=0;
  try{
    await document.fonts.ready;
    for(const {item,page,duration} of pages){
      signal.throwIfAborted();
      const stops=item.chapter.trail?.stops.length;
      const label=page<stops?"Tournament trail · "+(page+1)+" of "+stops:item.label;
      onProgress(elapsed/total,label);
      const renderer=await moviePageRenderer(album,item,page,signal);
      const turn=elapsed>0 && page===0;
      if(turn)prior.drawImage(canvas,0,0);
      const ranges=[...renderer.ranges];
      if(turn)ranges.push([0,turnDuration]);
      if(item===album.cover)ranges.push([duration-2*1000/movieFPS,duration]);
      for(let at=0;at<duration;){
        signal.throwIfAborted();
        const next=nextMovieTime(at,duration,ranges);
        ctx.fillStyle="#091722";ctx.fillRect(0,0,movieWidth,movieHeight);
        await renderer.draw(ctx,at);
        if(turn && at<turnDuration){
          const offset=Math.round(movieWidth*(1-at/turnDuration)**3);
          ctx.drawImage(canvas,offset,0);
          ctx.drawImage(previous,0,0,offset,movieHeight,0,0,offset,movieHeight);
        }
        signal.throwIfAborted();
        try{await writer.add(canvas,elapsed+at,next-at,at===0);}
        catch(error){
          if(writer.ext!=="mp4")throw error;
          album.forceWebM=true;
          if(elapsed+at>0)throw error;
          writer.close();writer=await movieWriter(true);await writer.add(canvas,0,next,true);
        }
        onProgress((elapsed+next)/total,label);
        at=next;
        // Let cancel, back and scope changes interrupt a long encode.
        await new Promise(resolve=>setTimeout(resolve,0));
      }
      elapsed+=duration;
    }
    signal.throwIfAborted();
    return {blob:await writer.finish(),ext:writer.ext};
  }finally{writer.close();canvas.width=previous.width=1;}
}

$("gallery-video").onclick=async()=>{
  const album=socialSeason;
  if(!album || album.videoJob)return;
  const save=$("video-save"),button=$("gallery-video"),status=$("video-status"),progress=$("video-progress"),cancel=$("video-cancel");
  if(album.videoUrl){save.click();return;}
  const job=new AbortController();album.videoJob=job;
  $("video-export").hidden=false;button.disabled=true;cancel.hidden=progress.hidden=false;save.hidden=true;
  progress.value=0;status.textContent="Preparing video…";
  try{
    const movie=await renderStoryMovie(album,job.signal,(fraction,label)=>{
      if(job.signal.aborted)return;
      progress.value=Math.floor(100*fraction);
      const message="Creating video · "+label;
      if(status.textContent!==message)status.textContent=message;
    });
    job.signal.throwIfAborted();
    album.videoUrl=URL.createObjectURL(movie.blob);
    save.href=album.videoUrl;save.download=album.stem+"-Story."+movie.ext;save.hidden=false;
    status.textContent=movie.ext.toUpperCase()+" ready.";save.click();
  }catch(error){
    if(job.signal.aborted){if(socialSeason===album)$("video-export").hidden=true;}
    else{console.error("Season video export",error);status.textContent="Video export failed. Select Download video to try again.";}
  }finally{
    album.videoJob=null;
    if(socialSeason===album){button.disabled=false;progress.hidden=cancel.hidden=true;}
  }
};
$("video-cancel").onclick=()=>socialSeason?.videoJob?.abort();

;
"use strict";

// Eye positions in the standard printing, measured on a 252 × 144 contact sheet.
// Helmets, goggles and masks use their visible lenses.
const printedEyes={
  ahrininetailedfox:[53,48,85,44], akalirogueassassin:[99,47,122,46], ambessamatriarchofwar:[90,39,120,39],
  anniedarkchild:[78,55,126,60], aziremperorofthesands:[75,56,110,52], dariushandofnoxus:[64,47,92,44],
  dianascornofthemoon:[88,28,105,24], dravengloriousexecutioner:[132,59,160,63], ekkoboywhoshatteredtime:[95,42,123,39],
  evelynnagonysembrace:[96,31,129,26], ezrealprodigalexplorer:[44,56,79,54], fioragrandduelist:[90,54,123,51],
  garenmightofdemacia:[3,48,21,45], ireliabladedancer:[62,37,89,32], iverngreenfather:[81,47,128,49],
  jarvanivexemplarofdemacia:[76,35,99,31], jaxgrandmasteratarms:[147,99,177,96], jaycedefenderoftomorrow:[72,34,105,32],
  jhinvirtuoso:[100,32,119,31], jinxloosecannon:[95,32,126,36], kaisadaughterofthevoid:[164,40,186,45],
  kennenheartofthetempest:[144,59,209,67], khazixvoidreaver:[69,89,99,86], ksanteprideofnazumah:[175,27,191,30],
  leblancdeceiver:[31,52,53,50], leesinblindmonk:[83,64,111,61], leonaradiantdawn:[89,32,119,36],
  lilliabashfulbloom:[71,44,93,42], lucianpurifier:[93,35,107,37], luxladyofluminosity:[95,28,122,32],
  masteryiwujubladesman:[125,55,160,56],
  masteryiwujumaster:[146,40,169,43], melsoulsreflection:[115,42,144,42],
  missfortunebountyhunter:[120,49,139,46], mordekaiserironrevenant:[83,69,105,64], nasuscuratorofthesands:[63,32,63,32],
  oriannaladyofclockwork:[83,28,106,24], ornnfirebelowthemountain:[82,56,114,55], poppykeeperofthehammer:[108,94,160,88],
  pykebloodharborripper:[134,71,157,67], reksaivoidburrower:[87,16,130,16], renataglascchembaroness:[83,39,111,43],
  renektonbutcherofthesands:[188,44,188,44], rengarpridestalker:[76,64,104,59], riventheexile:[110,35,139,33],
  rumblemechanizedmenace:[50,87,105,82], seraphinestarryeyedsongstress:[57,29,82,33], setttheboss:[67,37,88,34],
  sheneyeoftwilight:[78,33,109,32], sivirbattlemistress:[78,49,108,45], teemoswiftscout:[36,79,112,83],
  vexgloomist:[65,100,133,121], viktorheraldofthearcane:[54,69,93,65], vipiltoverenforcer:[86,42,113,43],
  volibearrelentlessstorm:[85,36,117,36], yasuounforgiven:[85,55,112,58], zedmasterofshadows:[151,70,181,70],
  ziggshexplosivesexpert:[163,58,217,96]
};
const legendArtKey=name=>(name || "").toLowerCase().replace(/[^a-z0-9]/g,"");

function legendRoulette(p,art){
  if(!art)return storyBackdrop(null);
  const keys=Object.keys(cardLibrary.backdrops).sort();
  const winner=keys.indexOf(legendArtKey(p.legends[0].label));
  if(winner<0)return storyBackdrop(art);
  const slots=cardLibrary.story.reelOrder,rows=Math.ceil(slots.length/10);
  const strip=keys.map((_,i)=>{
    const key=keys[(winner+1+i)%keys.length],slot=slots.indexOf(key);
    const background=slot<0?'background-image:url(&quot;'+esc(cardLibrary.backdrops[key].standard.src)+'&quot;);background-size:cover;background-position:center':
      'background-position:'+((slot%10)*100/9)+'% '+(Math.floor(slot/10)*100/Math.max(1,rows-1))+'%';
    return '<span class="reel-print" data-legend="'+esc(key)+'" style="'+background+'"></span>';
  }).join("");
  const focus=art.exportFocus || [.5,art.focusY ?? .4];
  return '<div class="chapter-art identity-art" aria-hidden="true"><div class="winner-print"><img src="'+esc(art.src)+'" data-printing="'+esc(art.printing)+'" alt="" style="object-position:'+focus[0]*100+'% '+focus[1]*100+'%"></div>'+
    '<div class="roulette-window" style="--travel:'+(-37*(keys.length-1))+'cqw;--rows:'+rows+'"><div class="roulette-track">'+strip+'</div><i class="roulette-guide"></i></div></div>';
}
// The strip travels on the compositor. Only prints crossing its window need a
// perspective change. The same playback state owns the spin, pause and replay.
let wheelFrame=0;
function poseLegendPrint(print,offset){
  const side=Math.max(-1.6,Math.min(1.6,offset)),distance=Math.abs(side);
  print.style.transform="perspective(85cqw) translateY("+(distance*2.7)+"cqw) rotateY("+(-side*29)+"deg) scale("+(1-distance*.11)+")";
  print.style.setProperty("--shade",distance*.23);
}
function syncLegendWheel(scene,running){
  cancelAnimationFrame(wheelFrame);
  if(scene?.dataset.chapter!=="identity" || !["playing","paused"].includes(scene.dataset.reveal))return;
  const track=scene.querySelector(".roulette-track");
  if(!track)return;
  const prints=track.children;
  function paint(){
    if(scene!==activeScene)return;
    const spin=track.getAnimations()[0];
    if(!spin)return;
    const matrix=getComputedStyle(track).transform;
    const center=matrix==="none"?0:-new DOMMatrixReadOnly(matrix).m41/(.37*scene.clientWidth);
    const first=Math.max(0,Math.floor(center)-2),last=Math.min(prints.length-1,Math.ceil(center)+2);
    for(let i=first;i<=last;i++){
      poseLegendPrint(prints[i],i-center);
    }
    if(running && spin.playState!=="finished")wheelFrame=requestAnimationFrame(paint);
  }
  wheelFrame=requestAnimationFrame(paint);
}
function inkCross(x,y,size,tilt){
  return '<g transform="translate('+x+' '+y+') rotate('+tilt+') scale('+size/12+')"><path class="ink-stroke" pathLength="1" d="M-9 -10 Q-1 -5 10 9 M9 -11 Q1 -1 -10 8"/>'+
    '<path class="paint-tail" d="M8 5q0 5 1 11l1 4 1-3-1-10z M-9 -9l-5-4 4 7z M-13 9l-2 2 3-1z"/><circle class="paint-tail" cx="-13" cy="5" r=".75"/><circle class="paint-tail" cx="12" cy="-13" r="1.1"/></g>';
}
function streetPortrait(c,art){
  if(!art)return '<div class="duel-stage no-portrait" aria-hidden="true"></div>';
  const won=c.id==="tough-legend", eyes=printedEyes[legendArtKey(c.artLegend)];
  if(!eyes)return '<div class="duel-stage">'+storyBackdrop(art)+'</div>';
  const [x1,v1,x2,v2]=eyes,y1=v1*329/144,y2=v2*329/144;
  const x=(x1+x2)/2,y=(y1+y2)/2,span=Math.max(18,Math.min(50,Math.hypot(x2-x1,y2-y1) || 31));
  const scale=span/35;
  let paint;
  if(won){
    const crownX=Math.max(30*scale,Math.min(252-30*scale,x));
    const crownY=Math.max(32*scale,y-22*scale);
    paint='<g transform="translate('+crownX+' '+crownY+') rotate(-11) scale('+scale+')">'+
      '<path class="crown-wash" d="M-27 -17l17 9 10-19 10 16 19-16-5 35-45 3z"/>'+
      '<path class="ink-stroke" pathLength="1" d="M-25 3l-5-27 18 12 11-22 12 22 19-13-7 31z M-20 11l41-4"/>'+
      '</g>';
  } else {
    paint=inkCross(x1,y1,span*.36,-12)+(x1===x2 && y1===y2?"":inkCross(x2,y2,span*.38,10))+
      '<g transform="translate('+Math.min(223,x+span*.60)+' '+(y+span*.74)+') rotate(-17)"><path class="spark-stroke" d="m-9 2 11-3m-8 9 14-4"/><circle class="paint-tail" cx="12" cy="0" r="1.7"/></g>';
  }
  // Set the brush marks in the frame so both sides remain visible on narrow crops.
  const strokes=['M5 26 Q11 29 17 35','M2 42 Q9 42 15 44','M5 58 Q11 54 16 53']
    .map((d,i)=>'<path d="'+d+'" pathLength="1" style="--ray:'+i+'"/>').join("");
  const rays=won?'<svg class="victory-rays" viewBox="0 0 100 100" preserveAspectRatio="none"><g>'+strokes+'</g><g transform="translate(100 0) scale(-1 1)">'+strokes+'</g></svg>':"";
  return '<div class="duel-stage" aria-hidden="true"><div class="duel-print" style="--eye-x:'+x/252+';--eye-y:'+y/329+'">'+
    '<img src="'+esc(art.src)+'" alt="" data-printing="'+esc(art.printing)+'"><svg class="duel-ink" viewBox="0 0 252 329" preserveAspectRatio="none">'+paint+'</svg></div>'+rays+'</div>';
}

function duelChapter(c,art){
  return '<header class="duel-heading"><p class="edition-line">'+esc(c.kicker)+'</p><h2 id="chapter-title">'+esc(c.title)+'</h2></header>'+
    streetPortrait(c,art)+'<div class="duel-report"><strong class="result-value fit-name">'+esc(c.value)+'</strong><p class="duel-count">'+esc(c.unit)+'</p>'+
    c.visual+'<p class="story-context">'+esc(c.context)+'</p></div>';
}
function mirrorChapter(c,art){
  const eyes=art?.variant==="standard" && printedEyes[legendArtKey(c.artLegend)];
  const focus=eyes?[(eyes[0]+eyes[2])/504,(eyes[1]+eyes[3])/288]:art?.exportFocus || [.5,art?.focusY ?? .4];
  const print=art?'<img src="'+esc(art.src)+'" data-printing="'+esc(art.printing)+'" alt="">':"";
  const caption=c.artLegend?'<figcaption><b class="fit-name">'+esc(shortLegend(c.artLegend))+'</b><span>'+esc(pluralCount(c.legendMatches,"mirror match","mirror matches"))+' with this Legend'+(art?"":" · Art unavailable")+'</span></figcaption>':"<figcaption>Legend unlisted</figcaption>";
  return '<header class="mirror-heading"><h2 id="chapter-title">Mirror Match</h2></header>'+
    '<figure class="mirror-portrait" style="--eye-x:'+focus[0]+';--eye-y:'+focus[1]+'">'+
    '<div class="mirror-panes" aria-hidden="true"><div class="mirror-pane">'+print+'</div><div class="mirror-pane reflection">'+print+'</div><i class="mirror-seam"></i></div>'+caption+'</figure>'+
    '<div class="mirror-report"><p class="edition-line">Mirror win rate</p><strong class="mirror-rate">'+esc(c.value)+'</strong>'+
    '<p class="mirror-sample">Across '+esc(pluralCount(c.total,"mirror match","mirror matches"))+'</p>'+
    '<dl class="mirror-record">'+[["W","Win","Wins"],["L","Loss","Losses"],["D","Draw","Draws"]].map(([key,one,many])=>
      '<div><dt>'+esc(c.stats[key]===1?one:many)+'</dt><dd>'+fmt(c.stats[key])+'</dd></div>').join("")+'</dl></div>';
}

function setLegendBars(scene,p){
  scene.querySelectorAll(".story-leaders li").forEach((row,i)=>{
    const legend=p.legends[i];
    const colors=legendDomains(legend.label,legend.items[0]?.deck?.domains).map(d=>domainColors[d]).filter(Boolean);
    row.style.setProperty("--frequency",100*legend.length/p.legends[0].length+"%");
    row.style.setProperty("--domain-a",colors[0] || "#41576a");
    row.style.setProperty("--domain-b",colors[1] || colors[0] || "#293a4c");
  });
}
function storyAwards(tags){
  return tags?.length?'<ul class="season-tags chapter-awards" aria-label="Season awards">'+tags.map(t=>seasonTagItem(t)).join("")+'</ul>':"";
}
function storyFinal(p,s){
  return '<h2 class="sr-only" id="chapter-title">'+esc(p.name+", "+s.title)+'</h2><div class="story-poster" role="img" aria-label="'+
    esc(cardDescription(p,s).replace(/^.*?\. /,""))+'"><span class="poster-placeholder">'+esc(p.name)+'</span></div>';
}
async function renderStoryPoster(scene,p){
  const box=scene.querySelector(".story-poster");
  if(!box || box.dataset.rendering || box.querySelector("canvas"))return;
  box.dataset.rendering="true";
  const s=portraitSummary(p);
  try{
    const [art,emblem]=await Promise.all([socialImage(s.illustration?.src).catch(()=>null),socialImage(s.emblem).catch(()=>null),
      document.fonts.load("600 32px Cinzel"),document.fonts.load("400 32px Barlow")]);
    if(!scene.isConnected)return;
    const canvas=drawSeasonCard(p,s,art,emblem,{story:true});
    canvas.setAttribute("aria-hidden","true");box.replaceChildren(canvas);
  }finally{delete box.dataset.rendering;}
}

;
"use strict";

const placeKey=value=>String(value || "").normalize("NFKD").replace(/\p{M}/gu,"").toLowerCase()
  .replace(/ł/g,"l").replace(/['’]/g,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
const countryNames=new Intl.DisplayNames(["en"],{type:"region"});
const atlasPlaces=cardLibrary.story.places;
const countryKeys=new Map();
for(const [code,[name]] of Object.entries(atlasPlaces.countries)){
  for(const alias of [code,name,countryNames.of(code)])countryKeys.set(placeKey(alias),code);
}
for(const [alias,code] of Object.entries({usa:"US",uk:"GB",polska:"PL",magyarorszag:"HU",deutschland:"DE",korea:"KR"}))countryKeys.set(alias,code);
const atlasCities=atlasPlaces.cities.map(([city,code,lat,lon])=>({city,code,lat,lon,key:placeKey(city)}));
const hasPlaceWord=(text,key)=>(" "+text+" ").includes(" "+key+" ");
function locateTournament(e){
  const city=placeKey(e.city),country=placeKey(e.country),region=placeKey(e.region),title=placeKey(e.title);
  if(["online","remote","virtual"].includes(city) || /\bonline\b/.test(title+" "+region))return {label:"Online event"};
  if(Number.isFinite(e.latitude) && Number.isFinite(e.longitude) && Math.abs(e.latitude)<=90 && Math.abs(e.longitude)<=180){
    return {lat:e.latitude,lon:e.longitude,city:e.city,code:countryKeys.get(country),label:e.city || e.store || "Event location",level:"venue"};
  }
  const venue=atlasPlaces.events[e.key];
  const known=venue && atlasCities.find(c=>c.city===venue[0]);
  if(known)return {...known,label:known.city,level:"city",source:venue[1]};
  const suffix=placeKey(String(e.region || "").split(",").at(-1));
  const usAddress=hasPlaceWord(region,"united states") || hasPlaceWord(region,"usa") || /\bga \d{5}\b/.test(region);
  const regionCode=usAddress?"US":countryKeys.get(region) || ((suffix.length>2 || suffix==="uk")?countryKeys.get(suffix):null);
  let code=countryKeys.get(country) || regionCode;
  const cityMatch=value=>atlasCities.find(c=>(!code || code===c.code) && hasPlaceWord(value,c.key));
  let found=city && cityMatch(city);
  if(!city){
    const fromTitle=cityMatch(title),fromRegion=cityMatch(region);
    // Some organizers publish a headquarters address. Use the event city when the title names it.
    const nearby=fromTitle && fromRegion && fromTitle.code===fromRegion.code &&
      Math.hypot((fromTitle.lon-fromRegion.lon)*Math.cos(fromTitle.lat*Math.PI/180),fromTitle.lat-fromRegion.lat)<.75;
    found=nearby?fromRegion:fromTitle || fromRegion;
    if(!found && region.includes(placeKey("서울")))found=atlasCities.find(c=>c.city==="Seoul");
    if(!found && region.includes("上海") && !fromTitle)code="CN";
    if(!found && hasPlaceWord(title,"taiwan"))code="TW";
  }
  if(found)return {...found,label:found.city,level:"city"};
  const point=atlasPlaces.countries[code];
  if(point)return {code,city:e.city,lat:point[1],lon:point[2],label:e.city || countryNames.of(code),level:"country"};
  return {label:e.city || e.country || "Location unlisted"};
}
function trailData(events){
  const stops=events.map(event=>{
    const place=locateTournament(event);
    return {event,place,frame:countryFrame(place)};
  });
  const countries=groups(stops,s=>s.place.code,code=>countryNames.of(code));
  return {stops,countries,frame:trailFrame(stops),unknown:stops.filter(s=>!s.place.code).length};
}
const mapPoint=place=>[(180+place.lon)*2,(84-place.lat)*2];
const worldWidth=720;
const nearestWorldX=(x,center)=>x+worldWidth*Math.round((center-x)/worldWidth);
const routeLift=(dx,dy)=>Math.min(27,Math.hypot(dx,dy)*.15);

function countryFrame(place){
  if(!place.level)return null;
  const [x,y]=mapPoint(place),bounds=atlasPlaces.countryBounds[place.code];
  if(!bounds)return {x,y,width:22,height:14};
  const [west,south,east,north]=bounds,span=(east-west)*2;
  const center=nearestWorldX((180+(west+east)/2)*2,x);
  // A venue on an island or outside the main landmass still belongs in the frame.
  const left=Math.min(x,center-span/2),right=Math.max(x,center+span/2);
  const top=Math.min(y,(84-north)*2),bottom=Math.max(y,(84-south)*2);
  return {x:(left+right)/2,y:(top+bottom)/2,width:Math.max(9,right-left),height:Math.max(6,bottom-top)};
}

function trailFrame(stops){
  const frames=stops.map(s=>s.frame).filter(Boolean);
  if(!frames.length)return {x:360,y:160,width:720,height:320};
  // Cut the overview in the largest empty longitude gap between country outlines.
  const intervals=[];
  for(const f of frames){
    const left=((f.x-f.width/2)%worldWidth+worldWidth)%worldWidth,right=left+f.width;
    intervals.push([left,Math.min(worldWidth,right)]);
    if(right>worldWidth)intervals.push([0,right-worldWidth]);
  }
  intervals.sort((a,b)=>a[0]-b[0]);
  let end=intervals[0][1],start=intervals[0][0],gap=0;
  for(const [left,right] of intervals.slice(1)){
    if(left-end>gap){gap=left-end;start=left;}
    end=Math.max(end,right);
  }
  const closingGap=intervals[0][0]+worldWidth-end;
  if(closingGap>=gap){gap=closingGap;start=intervals[0][0];}
  const width=worldWidth-gap;
  let top=Math.min(...frames.map(f=>f.y-f.height/2));
  const bottom=Math.max(...frames.map(f=>f.y+f.height/2));
  let previous=null;
  for(const {place} of stops){
    if(!["city","venue"].includes(place.level)){previous=null;continue;}
    const [x,y]=mapPoint(place);
    if(previous){
      const dx=nearestWorldX(x,previous[0])-previous[0];
      top=Math.min(top,Math.min(previous[1],y)-routeLift(dx,y-previous[1])/2);
    }
    previous=[x,y];
  }
  return {x:(start+width/2)%worldWidth,y:(top+bottom)/2,width,height:bottom-top};
}

function pageFrame(trail,page){return trail.stops[page]?.frame || trail.frame;}

function fitTrailCamera(scene,frame,animate=false,exportFlight=false){
  const camera=scene.querySelector(".map-camera"),svg=camera.ownerSVGElement;
  const w=svg.clientWidth,h=svg.clientHeight;
  if(!w || !h)return;
  const zoom=Math.min(w*.82/frame.width,h*.76/frame.height);
  const dx=w/2-zoom*frame.x,dy=h/2-zoom*frame.y;
  const pin=camera.querySelector(".map-pin.active"),point=pin?.transform.baseVal.getItem(0).matrix;
  function view(x,y,k){
    return {transform:"translate("+w/2+"px,"+h/2+"px) scale("+k+") translate("+(-x)+"px,"+(-y)+"px)","--atlas-zoom":k};
  }
  const next=view(frame.x,frame.y,zoom),prior=camera.style.transform;
  const before=animate && prior && (exportFlight || (!motionPreference.matches && scene===activeScene))
    ? new DOMMatrixReadOnly(getComputedStyle(camera).transform) : null;
  camera.style.transform=next.transform;
  // At world scale several countries can share a few pixels. Give the active stop first choice of space.
  const occupied=[];
  function reserve(label,position){
    const box=label.getBBox();
    const x=dx+zoom*position.e+box.x,y=dy+zoom*position.f+box.y;
    const rect={left:x-2,right:x+box.width+2,top:y-1,bottom:y+box.height+1};
    if(occupied.some(r=>r.left<rect.right && r.right>rect.left && r.top<rect.bottom && r.bottom>rect.top))return false;
    occupied.push(rect);
    return true;
  }
  if(pin)reserve(pin.querySelector(".active-location"),point);
  for(const label of camera.querySelectorAll(".map-labels text")){
    const position=label.parentNode.transform.baseVal.getItem(0).matrix;
    label.style.visibility=reserve(label,position)?"visible":"hidden";
  }
  const flights=camera.getAnimations();
  if(camera.style.transform===prior && !(animate && flights.some(a=>a.playState==="paused")))return;
  for(const flight of flights)flight.cancel();
  camera.style.setProperty("--atlas-zoom",zoom);
  if(before){
    // Retarget from the visible camera, including half-finished flights, on the shortest world copy.
    const x=nearestWorldX((w/2-before.e)/before.a,frame.x),y=(h/2-before.f)/before.a;
    const travelX=frame.x-x,travelY=frame.y-y;
    const distance=Math.hypot(travelX/w,travelY/h);
    const wide=Math.min(before.a,zoom,1/Math.max(distance,.001));
    const poses=[view(x,y,before.a)];
    if(wide<Math.min(before.a,zoom)*.8){
      // Pull back for a long crossing before closing in on the destination.
      poses.push(view(x+travelX*.20,y+travelY*.20,wide),view(x+travelX*.80,y+travelY*.80,wide));
    }
    poses.push(next);
    const flight=camera.animate(poses,{duration:poses.length>2?1100:740,easing:"cubic-bezier(.35,0,.2,1)"});
    if(manualPause)flight.id="manual-map-step";
  }
}
const atlasResizeObserver=new ResizeObserver(entries=>{
  for(const {target} of entries){
    const scene=target.closest(".chapter-scene");
    if(scene===activeScene)fitTrailCamera(scene,pageFrame(cards[chapter].trail,Number(scene.dataset.trailPage)));
  }
});
const stampsPerPage=9;
function passportPages(trail){return Math.max(1,Math.ceil(trail.countries.length/stampsPerPage));}
function mapPages(trail){return trail.stops.length+passportPages(trail);}

function mapScene(c,p){
  return '<header class="atlas-heading"><p class="edition-line">'+esc(p.year)+(c.tierZero?' · Tier 0 circuit':p.premierOnly?' · Premier circuit':' · Season circuit')+'</p>'+
    '<h2 id="chapter-title">Your tournament trail</h2></header>'+
    '<div class="atlas-chart" aria-hidden="true"><svg><defs><g id="trail-world">'+
    '<image href="'+esc(cardLibrary.story.world)+'" width="720" height="320"/><path class="map-grid" d="'+
    Array.from({length:11},(_,i)=>'M'+(60*(i+1))+' 0v320').join(' ')+
    [48,108,168,228,288].map(y=>'M0 '+y+'h720').join(' ')+'"/></g></defs><g class="map-camera"><use href="#trail-world" x="-720"/><use href="#trail-world"/><use href="#trail-world" x="720"/>'+
    '<g class="map-labels"></g><g class="map-route"></g><g class="map-pins"></g></g></svg>'+
    '<span class="map-north">N <i></i></span><span class="map-locator"></span></div>'+
    '<section class="atlas-page"></section><div class="atlas-nav"><span class="trail-range"></span>'+
    '<button type="button" class="passport-jump" data-passport>Passport</button>'+
    '<button type="button" data-page-step="-1" aria-label="Previous story">‹</button>'+
    '<button type="button" data-page-step="1" aria-label="Next stop">›</button></div>';
}
const tierColors={championship:"#ffce75",qualifier:"#ceadff",skirmish:"#99d2ff",local:"#90e0bf",circuit:"#ffac95",other:"#c7d7de"};
function mapLayers(scene,trail,current,summary,frame){
  const {stops,countries}=trail;
  const visible=summary?stops:stops.slice(0,current+1);
  const geo=visible.filter(s=>s.place.level);
  const place=summary?null:stops[current].place;
  function point(p){
    const [x,y]=mapPoint(p);
    return [nearestWorldX(x,frame.x),y];
  }
  scene.querySelector(".map-labels").innerHTML=countries.map(({value:code,label})=>{
    if(place?.level==="country" && code===place.code)return "";
    const [,lat,lon]=atlasPlaces.countries[code],[x,y]=point({lat,lon});
    const labelY=code===place?.code?27:13;
    return '<g transform="translate('+x+' '+y+')"><text class="map-symbol" y="'+labelY+'">'+esc(label)+'</text></g>';
  }).join("");
  let previous=null,lines="";
  for(const stop of visible){
    if(!["city","venue"].includes(stop.place.level)){previous=null;continue;}
    const [sx,sy]=point(stop.place);
    if(previous){
      const [px,py]=previous, distance=Math.abs(sx-px);
      if(distance>.15 || Math.abs(sy-py)>.15){
        const wrap=distance>360?(sx>px?-720:720):0;
        const arc=(from,to)=>'M'+from+' '+py+'Q'+(from+to)/2+' '+(Math.min(py,sy)-routeLift(to-from,sy-py))+' '+to+' '+sy;
        lines+=arc(px,sx+wrap);
        if(wrap)lines+=arc(px-wrap,sx);
      }
    }
    previous=[sx,sy];
  }
  scene.querySelector(".map-route").innerHTML=lines?'<path d="'+lines+'"/>':"";
  const clusters=groupBy(geo,s=>[s.place.level,s.place.lat,s.place.lon].join("/"));
  scene.querySelector(".map-pins").innerHTML=[...clusters.values()].map(group=>{
    const stop=group.at(-1),[px,py]=point(stop.place);
    const active=!summary && stop===stops[current];
    const radius=summary?3.5:active?2.5:3;
    const ring=active?'<circle class="pin-pulse" r="5"/>':"";
    const marker=active && stop.place.level!=="country"?'<g transform="scale(1.6)"><path class="stop-pin" d="M0 0C-1.3-2.1-3.1-3.3-3.1-5.3a3.1 3.1 0 1 1 6.2 0C3.1-3.3 1.3-2.1 0 0Z"/><circle class="pin-eye" cy="-5.2" r=".93"/></g>':"";
    const visits=group.map(s=>'<circle class="event-pin" data-event="'+esc(s.event.key)+'" r="'+radius+'"><title>'+esc(s.event.title)+'</title></circle>').join("");
    const alignRight=px>frame.x;
    const activeLabel=active?'<text class="active-location" x="'+(alignRight?-8:8)+'" y="-6" text-anchor="'+(alignRight?"end":"start")+'">'+
      esc(place.level==="country"?countryNames.of(place.code):place.label)+'</text>':"";
    return '<g transform="translate('+px+' '+py+')" data-visits="'+group.length+'" class="map-pin '+(active?'active ':'')+stop.place.level+'"><g class="map-symbol">'+
      ring+visits+marker+activeLabel+(summary && group.length>1?'<circle class="repeat-pin" r="8"/><text class="map-visits" y="2.5">'+group.length+'</text>':'')+'</g></g>';
  }).join("");
  scene.querySelector(".map-locator").textContent=summary?"":["city","venue"].includes(place.level)?
    Math.abs(place.lat).toFixed(1)+"°"+(place.lat<0?"S":"N")+"  "+Math.abs(place.lon).toFixed(1)+"°"+(place.lon<0?"W":"E"):
    place.level==="country"?"Country location":"Location unavailable";
}
function stopTicket(stop){
  const {event:e,place}=stop,[tier,label]=tournamentTier(e);
  const legend=e.deck?.name,art=legendBackdrop(legend);
  const standing=e.place?finishText(e):"Finish unlisted";
  const played=e.matches.filter(isPlayed),published=publishedRecord(e.published);
  const outcome=published?record(published):played.length?series(played):"";
  const country=place.code?countryNames.of(place.code):"";
  const location=[place.label,country!==place.label?country:""].filter(Boolean).join(" · ");
  return '<article class="atlas-stop" style="--tier:'+tierColors[tier]+'"><div class="stop-meta"><span>'+esc(label)+'</span><time datetime="'+esc(e.date)+'">'+esc(date(e.date))+'</time></div>'+
    '<p class="stop-location">'+(place.source?link(location,place.source):esc(location))+'</p><h3>'+esc(e.title)+'</h3><div class="stop-deck">'+
    (art?'<img src="'+esc(art.src)+'" alt="" style="object-position:50% '+(art.focusY ?? .35)*100+'%">':'')+
    '<div><small>Legend</small><b>'+esc(legend?shortLegend(legend):"Unlisted")+'</b></div><div><small>Result</small><b>'+esc(standing)+'</b>'+
    (outcome?'<span>'+esc(outcome)+' W–L–D</span>':'')+'</div></div></article>';
}
function passport(trail,page){
  const {countries,unknown}=trail,offset=page*stampsPerPage;
  const stamps=countries.slice(offset,offset+stampsPerPage).map((g,j)=>{
    return '<li class="country-stamp" style="--stamp:'+["#b6dadd","#eac587","#a8ccad","#c0bee3"][((offset+j)%4)]+'"><strong>'+esc(g.value)+'</strong><span>'+esc(g.label)+'</span><small>'+esc(pluralCount(g.length,"tournament"))+'</small><time>'+esc(date(g.items[0].event.date))+'</time></li>';
  }).join("");
  const total=countries.length?'<strong>'+fmt(countries.length)+'</strong> '+esc(noun(countries.length,"country","countries"))+' visited':"Countries unlisted";
  return '<div class="passport-book"><p class="passport-total">'+total+'</p>'+
    (stamps?'<ul class="passport-stamps">'+stamps+'</ul>':'')+(unknown?'<p class="unlocated-note">'+esc(pluralCount(unknown,"event"))+' without a recorded country.</p>':'')+'</div>';
}
function fillMapPage(scene,c,page,entering=false){
  const trail=c.trail,n=trail.stops.length,isSummary=page>=n;
  scene.dataset.trailPage=page;
  scene.toggleAttribute("data-passport",isSummary);
  scene.querySelector(".atlas-heading h2").textContent=isSummary?"Your tournament passport":"Your tournament trail";
  scene.querySelector(".atlas-page").innerHTML=isSummary?passport(trail,page-n):stopTicket(trail.stops[page]);
  const frame=pageFrame(trail,page);
  mapLayers(scene,trail,page,isSummary,frame);
  const total=mapPages(trail);
  scene.querySelector(".trail-range").textContent=isSummary?(passportPages(trail)>1?"Passport "+(page-n+1)+" / "+passportPages(trail):pluralCount(n,"tournament")):"Stop "+(page+1)+" / "+n;
  scene.querySelector("[data-passport].passport-jump").textContent=isSummary?"View route":"Passport";
  scene.querySelector('[data-page-step="-1"]').setAttribute("aria-label",page===0?"Previous story":page>n?"Previous passport page":"Previous stop");
  scene.querySelector('[data-page-step="1"]').setAttribute("aria-label",page===total-1?"Next story":isSummary?"Next passport page":"Next stop");
  const awards=scene.querySelector(".chapter-awards");
  if(awards){
    const tags=isSummary?c.tags:c.tags.filter(tag=>["local-champion","rq-winner","regional-top-eight","regional-finalist","rq-competitor"].includes(tag.kind) && tag.events.some(e=>e.key===trail.stops[page].event.key));
    awards.innerHTML=tags.map(t=>seasonTagItem(t)).join("");
    awards.hidden=!tags.length;
  }
  if(scene.isConnected){
    const svg=scene.querySelector(".atlas-chart svg");
    if(entering)for(const flight of svg.querySelector(".map-camera").getAnimations())flight.cancel();
    atlasResizeObserver.observe(svg);
    fitTrailCamera(scene,frame,!entering);
  }
}

;
"use strict";

let chapters = [];
let statsProfile;
function seasonPeriod(p) {
  const from=p.days[0],to=lastOf(p.days);
  return (from===to?date(from):date(from)+" – "+date(to))+", "+p.year;
}
function landing() {
  releaseStoryGallery();
  statsProfile=null;
  initializeLanding();
  $("landing").hidden=false;
  $("reader").hidden=true;
  syncStoryPlayback();
  const url = new URL(location.href);
  url.searchParams.delete("archive"); url.searchParams.delete("player"); url.searchParams.delete("scope"); url.searchParams.delete("art"); url.searchParams.delete("card");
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
    img.decoding = "async";
    if(card===center) img.fetchPriority="high";
    img.src = card.preview || card.src;
    const surface = document.createElement("span");
    surface.className = card === center ? "foil-card foil-center" : "foil-card";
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
  const foil = poster.querySelector(".foil-center");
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
  url.searchParams.delete("card");
  if(premier&&key!=="import")url.searchParams.set("scope","premier");
  if(key!=="import") {
    url.searchParams.set(data.archive?"archive":"player",key);
    if(!openStory)url.searchParams.set("card","1");
  }
  try { history.replaceState(null,"",url); } catch {}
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
  setSocialSeason(profile,portraitSummary(profile));
  renderStatsTags(profile.honors.tags);
  $("collection").innerHTML=chapters.map((c,i)=>'<button class="metric" data-stat="'+i+'"><span>'+esc(c.name)+'</span><strong>'+esc(c.figure)+'</strong><small>'+esc(c.unit)+'</small></button>').join("");
  window.scrollTo(0,0);
}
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
  const {scorecard,rank,tags}=p.honors;
  const lead=p.legends[0];
  const tied=lead && p.legends.filter(g=>g.length===lead.length).length>1;
  return {
    illustration:backgroundForProfile(p),
    legend:lead?.label || "",
    legendLabel:tied?"Tied for most played":"Most-played Legend",
    period:seasonPeriod(p),
    title:p.honors.title,rank,emblem:cardLibrary.emblems[rank],tags,
    scorecard, rate:pct(scorecard.rate),
    hasRate:scorecard.sample>0,
    scoreLabel:scorecard.sample?recordWords(scorecard):"No match record listed",
    sourceLabel:scorecardSource(p)
  };
}
function storyBackdrop(art, neutralYear) {
  const [x,y]=art?.exportFocus || [.5,art?.focusY ?? .4];
  const visual=art?'<img alt="" src="'+esc(art.src)+'" data-printing="'+esc(art.printing)+'" style="object-position:'+100*x+'% '+100*y+'%">':
    neutralYear?'<span class="neutral-year">'+esc(neutralYear)+'</span>':"";
  return '<div class="chapter-art" aria-hidden="true">'+visual+'</div>';
}
function openingPortrait(c,p){
  const photos=communityPhotos.map(photo=>'<figure class="community-print"><a href="'+photoPage(photo)+'" target="_blank" rel="noopener noreferrer">'+
    '<img src="https://live.staticflickr.com/65535/'+photo.image+'.jpg" alt="'+esc(photo.alt)+'" referrerpolicy="no-referrer">'+
    '<span class="print-caption">'+esc(photo.city)+' <span aria-hidden="true">↗</span></span></a></figure>').join("");
  return '<header class="season-intro"><p class="edition-line">'+(String(p.year)==="2026"?"Season One":"Season Wrapped")+' <span>'+esc(p.year)+'</span></p>'+
    '<h2 id="chapter-title">Riftbound <em>Wrapped</em></h2></header>'+
    '<div class="community-collage" role="group" aria-label="Scenes from the Riftbound community">'+photos+'</div>'+
    '<div class="intro-signature"><p class="edition-line">Your '+(p.premierOnly?'premier ':'')+'season</p><p class="intro-player fit-name">'+esc(p.name)+'</p>'+
    '<dl class="intro-counts"><div><dt>'+esc(noun(c.count,"tournament"))+' played</dt><dd>'+fmt(c.count)+'</dd></div>'+
    '<div><dt>'+(c.opponents?esc(noun(c.opponents,"opponent"))+' on record':"Opponents unlisted")+'</dt><dd>'+(c.opponents?fmt(c.opponents):"—")+'</dd></div></dl></div>';
}
function metricChapter(c) {
  const carriesName = ["identity","matchup","tough-legend","nemesis"].includes(c.id) && !/^\d+$/.test(c.value);
  const valueClass = carriesName ? " fit-name" : String(c.value).length > 9 ? " long-value" : "";
  const chartFirst=["calendar","streak"].includes(c.id);
  const visual=c.visual?'<div class="story-visual">'+c.visual+'</div>':"";
  return '<header class="chapter-prompt"><p class="story-kicker">'+esc(c.kicker)+'</p><h2 id="chapter-title">'+esc(c.title)+'</h2></header>'+
    '<div class="chapter-result'+(chartFirst?' chart-first':'')+'"><div class="chapter-data">'+
    (chartFirst?visual:"")+
    '<div class="result-text"><strong class="result-value'+valueClass+'">'+esc(c.value)+'</strong>'+
    '<span>'+esc(c.unit)+'</span></div>'+(c.percentile?'<p class="championship-percentile">'+esc(c.percentile)+'</p>':"")+(c.field||"")+'</div></div>'+
    '<div class="chapter-copy">'+(chartFirst?"":visual)+'<p class="story-context">'+esc(c.context)+'</p></div>';
}
function seasonTagItem(t,index) {
  const style=badgeStyle(t);
  const variants=style.compact!==style.label?' data-full="'+esc(style.label)+'" data-compact="'+esc(style.compact)+'"'+(t.kind==="legend-main"?' data-main':''):"";
  const mark=badgeIcons[style.shine?"sparkle":style.icon];
  let icon="";
  if (mark) {
    const [left,top,width,height]=mark.bounds;
    const viewBox=[left+(width-18)/2,top+(height-18)/2,18,18].join(" ");
    icon='<svg aria-hidden="true" viewBox="'+viewBox+'"><path fill="currentColor" fill-rule="evenodd" d="'+mark.path+'"/></svg>';
  }
  const colors=' style="--tag-fill:linear-gradient(110deg,'+style.colors.join(",")+');--tag-ink:'+style.ink+'"';
  const label=esc(t.label), content=icon+'<span class="fit-name"'+variants+'>'+esc(style.label)+'</span>';
  if (index===undefined) return '<li title="'+label+'" aria-label="'+label+'"'+colors+'>'+content+'</li>';
  const id="tag-meaning-"+index;
  return '<li'+colors+'><button type="button" data-tag-name="'+label+'" aria-describedby="'+id+'"><span class="tag-pill">'+content+
    '</span></button><span class="tag-tip" id="'+id+'" role="tooltip" hidden>'+esc(t.reason)+'</span></li>';
}

const statsTags=$("stats-tags");
let openTag, pinnedTag;
function showTagMeaning(item) {
  if (openTag) openTag.querySelector(".tag-tip").hidden=true;
  openTag=item;
  if (!item) { pinnedTag=null; return; }
  statsTags.style.setProperty("--tip-start",item.offsetLeft+"px");
  const tip=item.querySelector(".tag-tip");
  tip.hidden=false;
  tip.classList.remove("above");
  const tagBox=statsTags.getBoundingClientRect();
  if(innerHeight-tagBox.bottom<tip.offsetHeight && tagBox.top>innerHeight-tagBox.bottom)tip.classList.add("above");
}
function renderStatsTags(tags) {
  showTagMeaning(null);
  statsTags.innerHTML=tags.map((tag,i)=>seasonTagItem(tag,i)).join("");
  statsTags.hidden=!tags.length;
  for (const item of statsTags.children) {
    const button=item.querySelector("button");
    item.onpointermove=e=>{ if (e.pointerType==="mouse" && openTag!==item) showTagMeaning(item); };
    item.onpointerleave=e=>{
      if (e.pointerType==="mouse" && openTag===item && !item.contains(document.activeElement)) showTagMeaning(null);
    };
    button.onfocus=()=>showTagMeaning(item);
    button.onblur=()=>{ if (openTag===item) showTagMeaning(null); };
    button.onclick=()=>{
      if (pinnedTag===item && openTag===item) showTagMeaning(null);
      else { showTagMeaning(item); pinnedTag=item; }
    };
  }
  fitNames(statsTags);
}
document.addEventListener("pointerdown",e=>{ if (openTag && !openTag.contains(e.target)) showTagMeaning(null); });
document.addEventListener("keydown",e=>{ if (openTag && e.key==="Escape") showTagMeaning(null); });
new ResizeObserver(()=>fitNames(statsTags)).observe(statsTags);
document.fonts.addEventListener("loadingdone",()=>fitNames(statsTags));

const tagMeasure=document.createElement("canvas").getContext("2d");
const tagBaseline=document.createElement("span");
tagBaseline.style.display="inline-block";
function centerTagInk(label) {
  const css=getComputedStyle(label), pill=label.parentElement;
  const scale=pill.getBoundingClientRect().width/parseFloat(getComputedStyle(pill).width);
  if (!scale) return;
  const pixels=window.devicePixelRatio*scale;
  tagMeasure.font=css.fontWeight+" "+parseFloat(css.fontSize)*pixels+"px "+css.fontFamily;
  const ink=tagMeasure.measureText(label.textContent);
  const icon=label.previousElementSibling;
  // The flex row includes the blank side bearings of the letters and the SVG view box.
  const left=icon?(1-icon.getBBox().width/icon.viewBox.baseVal.width)*parseFloat(getComputedStyle(icon).width)/2:-ink.actualBoundingBoxLeft/pixels;
  const right=(ink.width-ink.actualBoundingBoxRight)/pixels;
  // An empty inline block sits on the actual baseline, including when emoji use a fallback font.
  label.append(tagBaseline);
  const box=label.getBoundingClientRect();
  const baseline=(tagBaseline.getBoundingClientRect().top-box.top-box.height/2)/scale;
  tagBaseline.remove();
  const inkMid=(ink.actualBoundingBoxAscent-ink.actualBoundingBoxDescent)/(2*pixels);
  pill.style.setProperty("--tag-shift-x",(right-left)/2+"px");
  label.style.setProperty("--tag-shift-y",inkMid-baseline+"px");
}
// Measure the actual glyphs, including fallback fonts and letter spacing, in their final layout.
function fitNames(root) {
  if (!root) return;
  const labels = root.querySelectorAll(".fit-name");
  if (!labels.length) return;
  for (const label of labels) label.style.removeProperty("font-size");
  const range = document.createRange();
  const tagLabels=[...root.querySelectorAll(".season-tags .fit-name")];
  const variants=tagLabels.filter(el=>el.hasAttribute("data-compact"));
  for (const el of variants) el.textContent=el.dataset.full;
  if (variants.length && variants[0].getClientRects().length) {
    const inkWidth=el=>{
      range.selectNodeContents(el);
      return range.getBoundingClientRect().width;
    };
    const full=new Map(tagLabels.map(el=>[el,inkWidth(el)]));
    const overflow=tagLabels.reduce((sum,el)=>sum+Math.max(0,full.get(el)-el.getBoundingClientRect().width),0);
    if (overflow>.25) {
      for (const el of variants) el.textContent=el.dataset.compact;
      const options=variants.map(el=>({el,main:el.hasAttribute("data-main"),saving:full.get(el)-inkWidth(el)}));
      const shortened=new Set(tagPhrasesToShorten(options,overflow));
      for (const option of options) {
        if (!shortened.has(option)) option.el.textContent=option.el.dataset.full;
      }
    }
  }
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
  for (const label of tagLabels) {
    const button=label.closest("button[data-tag-name]");
    if(button){
      const full=button.dataset.tagName,visible=label.textContent;
      button.setAttribute("aria-label",visible===full?full:visible+" ("+full+")");
    }
    if(label.getClientRects().length)centerTagInk(label);
  }
}
const storyStage=$("stage");
const sceneCache=new Map();
const sceneGroups=new WeakMap();
let activeScene, deckWidth=0, destination=null, scrolling=false, touching=false;
let route=[], stops=[], scrollTimer=0, prepGeneration=0, touchOrigin=null;

function resetStoryDeck() {
  clearTimeout(scrollTimer);
  prepGeneration++;
  destination=null;
  scrolling=touching=false;
  touchOrigin=null;
  sceneSizeObserver.disconnect();
  atlasResizeObserver.disconnect();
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
  const scene=document.createElement("div");
  const template=document.createElement("template");
  scene.className="chapter-scene";
  scene.dataset.chapter=c.id;

  const seasonArt=backgroundForProfile(profile);
  const art=c.artLegend===undefined?seasonArt:legendBackdrop(c.artLegend,
    c.alternate || (c.artLegend===profile.legends[0]?.label && !["matchup","tough-legend","nemesis","mirror"].includes(c.id) && seasonArt?.variant==="alternate"));
  if(c.id==="opening") {
    template.innerHTML=openingPortrait(c,profile);
  } else if(c.id==="circuit") {
    c.trail=trailData(c.events);
    template.innerHTML=mapScene(c,profile);
  } else if(c.id==="final") {
    template.innerHTML=storyFinal(profile,portraitSummary(profile))+'<button type="button" class="view-gallery">View story gallery <span aria-hidden="true">↗</span></button>';
  } else if(c.id==="identity") {
    template.innerHTML=legendRoulette(profile,art)+metricChapter(c);
    setLegendBars(template.content,profile);
  } else if(c.id==="mirror") {
    template.innerHTML=mirrorChapter(c,art);
  } else if(c.id==="matchup" || c.id==="tough-legend") {
    template.innerHTML=duelChapter(c,art);
  } else {
    template.innerHTML=storyBackdrop(art)+metricChapter(c);
  }
  const awardSlot=template.content.querySelector(".duel-report, .mirror-report, .chapter-copy, .atlas-nav");
  if(awardSlot && c.tags?.length)awardSlot.insertAdjacentHTML(c.id==="circuit"?"beforebegin":"beforeend",storyAwards(c.tags));
  for (const img of template.content.querySelectorAll("img[src]")) {
    img.dataset.src=img.getAttribute("src");
    img.removeAttribute("src");
    img.decoding="async";
  }
  scene.append(template.content);
  scene.querySelector(".view-gallery")?.addEventListener("click",openStoryGallery);
  if(c.id==="circuit") {
    fillMapPage(scene,c,0);
    scene.querySelector(".atlas-nav").addEventListener("click",event=>{
      const button=event.target.closest("button");
      if(!button || scene!==activeScene)return;
      if(button.hasAttribute("data-passport")){
        const page=Number(scene.dataset.trailPage)<c.events.length?c.events.length:0;
        startStoryScene(scene,page);
      }else turnStory(Number(button.dataset.pageStep));
    });
  }
  for(const img of scene.querySelectorAll(".community-print img")) {
    img.addEventListener("error",()=>{img.closest("figure").dataset.unavailable="";});
  }
  scene.querySelectorAll(".chapter-portrait figcaption b, .story-leaders b").forEach(label => label.classList.add("fit-name"));
  const title=scene.querySelector("#chapter-title");
  title.removeAttribute("id");
  title.dataset.storyTitle="";
  prepareReveals(scene,c.id);
  let words=0;
  const text=document.createTreeWalker(scene,NodeFilter.SHOW_TEXT);
  while (text.nextNode()) words+=text.currentNode.data.match(/\S+/g)?.length || 0;
  scene.dataset.duration=c.id==="identity"?11300:c.id==="final"?8500:Math.max(6500,Math.min(15500,3300+words*235));
  scene.inert=true;
  scene.setAttribute("aria-hidden","true");
  sceneCache.set(index,scene);
  return scene;
}
// Set the timings once. The result is also the static, fully readable card in reduced motion.
function prepareReveals(scene,id) {
  scene.dataset.reveal="queued";
  // A group has one readable destination, regardless of how many elements animate in it.
  const groups=[];
  function group(...cues) {
    let start=Infinity, end=0;
    for(const [selector,delay,stagger=0,motion="rise"] of cues){
      scene.querySelectorAll(selector).forEach((el,i)=>{
        const at=delay+i*stagger;
        el.dataset.beat=motion;
        el.style.setProperty("--cue",at+"ms");
        start=Math.min(start,at);
        end=Math.max(end,at+450); // Duration of chapter-reveal in interface.css.
      });
    }
    if(end)groups.push({start,end});
  }
  if(id==="opening"){
    group([".season-intro h2",120],[".community-print",340,230,"photo"]);
    group([".intro-signature > p",1400,120],[".intro-counts > div",1720,180]);
  }else if(id==="identity"){
    const reveal=scene.querySelector(".roulette-track")?5380:320;
    group([".result-value",reveal],[".result-text > span",reveal+200]);
    group([".story-leaders li",reveal+850,200,"slide"],[".story-context",reveal+1830],[".chapter-awards",reveal+2020]);
  }else if(id==="matchup" || id==="tough-legend" || id==="nemesis"){
    const reveal=id==="nemesis"?320:1150;
    group([".result-value",reveal],[".duel-count, .result-text > span",reveal+220]);
    group([".meeting-strip p",reveal+850],[".meeting-strip li",reveal+1000,130,"slide"],
      [".story-context",reveal+1650],[".chapter-awards",reveal+1830]);
  }else if(id==="mirror"){
    group([".mirror-portrait figcaption",650]);
    group([".mirror-rate, .mirror-sample",1350],[".mirror-record",1830],[".chapter-awards",2050]);
  }else if(id==="streak"){
    const wins=scene.querySelectorAll(".story-run > span").length;
    const interval=Math.min(445,Math.round(3800/Math.max(1,wins-1)));
    const totalAt=900+(wins-1)*interval;
    group([".story-run > span",230,interval,"stamp"]);
    group([".result-value",totalAt,0,"stamp"],[".result-text > span",totalAt+230],
      [".story-context",totalAt+590],[".chapter-awards",totalAt+830]);
  }else if(id==="calendar"){
    group([".story-bar i",190,88,"grow"],[".story-bar b",300,88]);
    group([".result-value",1900],[".result-text > span",2130],[".story-context",2400],[".chapter-awards",2580]);
  }else if(id==="regional"){
    group([".result-value",320,0,"stamp"],[".result-text > span",730],[".field-track",930,0,"sweep"],
      [".field-limits",1090],[".championship-percentile",1550]);
    group([".story-splits > span",2220,190],[".story-context",2500],[".chapter-awards",2700]);
  }else if(id==="circuit"){
    group([".chapter-awards",120]);
  }else if(id!=="final"){
    group([".result-value",320,0,id==="finish"?"stamp":"rise"],[".result-text > span",730],
      [".field-track",930,0,"sweep"],[".field-limits",1090],[".story-splits > span",1260,190],
      [".story-context",2250],[".chapter-awards",2430]);
  }
  sceneGroups.set(scene,groups);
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
  if(scene.dataset.chapter==="final")renderStoryPoster(scene,profile);
  if(scene.dataset.chapter==="identity")scene.style.setProperty("--legend-sheet",'url("'+cardLibrary.story.reel+'")');
  const winner=scene.querySelector(".winner-print img");
  const lastPrint=scene.querySelector(".reel-print:last-child");
  if(winner && lastPrint){
    lastPrint.style.backgroundImage='url("'+(winner.dataset.src || winner.src)+'")';
    lastPrint.style.backgroundSize="cover";
    lastPrint.style.backgroundPosition=winner.style.objectPosition;
  }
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
function keepProgressVisible(){
  const strip=$("progress"),button=strip.children[chapter];
  if(!button || !strip.clientWidth || strip.scrollWidth<=strip.clientWidth)return;
  const frame=strip.getBoundingClientRect(),target=button.getBoundingClientRect();
  if(target.left<frame.left)strip.scrollLeft+=target.left-frame.left;
  else if(target.right>frame.right)strip.scrollLeft+=target.right-frame.right;
}
function selectChapter(index,atEnd=false) {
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
  keepProgressVisible();
  const c=cards[index];
  startStoryScene(activeScene,atEnd && c.id==="circuit"?mapPages(c.trail)-1:undefined);
  const last=sceneGroups.get(activeScene).at(-1);
  if(atEnd && c.id!=="circuit" && !motionPreference.matches && last)seekStoryGroup(last.end);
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
function showChapter(index,atEnd=false) {
  if (!cards[index]) return;
  touchOrigin=null;
  const from=chapter;
  if (!activeScene || !deckWidth || !shouldAnimateTurn() || index===from) {
    selectChapter(index,atEnd);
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
  selectChapter(index,atEnd);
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
  if(touchOrigin!==null && Math.abs(index-touchOrigin)>1){
    // Some mobile browsers carry a fast fling past the first snap point.
    selectChapter(touchOrigin+Math.sign(index-touchOrigin));
    alignDeck();
    return;
  }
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
    touchOrigin=null;
    readyScene(chapter-1);
    readyScene(chapter+1);
  }
},{passive:true});
function detail(label,title,html){
  $("detail-label").textContent=label;
  $("detail-title").textContent=title;
  $("detail-content").innerHTML=html;
  $("detail-dialog").showModal();
  for(const box of $("detail-content").querySelectorAll(".table-wrap")) box.tabIndex=0;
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

$("story-tab").onclick=()=>{
  if (!cards.length) return;
  manualPause=motionPreference.matches;
  selectChapter(0);
  setView(false);
};
$("close-story").onclick=()=>setView(true);
let galleryRequested=false;
function openStoryGallery(){
  galleryRequested=true;
  setView(true);
}
$("story-dialog").addEventListener("cancel",alignDeck);
$("story-dialog").addEventListener("click", event => {
  if (!event.composedPath().includes(storyFrame)) setView(true);
});
$("story-dialog").addEventListener("close", () => {
  if (!$("story-dialog").open && profile) {
    showStats();
    (galleryRequested?$("gallery-title"):$("story-tab")).focus({preventScroll:true});
    galleryRequested=false;
  }
  syncStoryPlayback();
});

$("files").onchange=uploadFiles;
$("generate").onclick=generateProfile;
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
  const inView = !dragging && storyInView && visible && !document.querySelector("dialog[open]:not(#story-dialog)");
  const running = inView && !manualPause && !storyFinished;
  storyStage.toggleAttribute("data-manual",manualPause);
  if (activeScene && activeScene.dataset.reveal!=="read") {
    activeScene.dataset.reveal=motionPreference.matches?"read":running?"playing":"paused";
  }
  syncLegendWheel(activeScene,running);
  for(const a of activeScene?.querySelector(".map-camera")?.getAnimations() || []){
    const moving=a.id==="manual-map-step"?inView:running;
    if(moving && a.playState==="paused")a.play();
    if(!moving && a.playState==="running")a.pause();
  }
  if (chapterClock && chapterClock.playState!=="finished") {
    if (running && chapterClock.playState==="paused") chapterClock.play();
    if (!running && chapterClock.playState!=="paused") chapterClock.pause();
  }
}

function storyPageDuration(c,scene,page){
  if(c.id!=="circuit")return Number(scene.dataset.duration);
  return page<c.events.length?Math.max(2400,4300-45*c.events.length):6500;
}

function startStoryScene(scene,page) {
  if (chapterClock) {
    chapterClock.onfinish = null;
    chapterClock.cancel();
  }
  storyFinished = false;
  const entering=page===undefined;
  if(entering)page=0;
  // Removing the animation rules resets cached chapters, including direct jumps and native swipes.
  if(entering){
    scene.dataset.reveal="queued";
    scene.getAnimations({subtree:true});
  }
  scene.dataset.reveal=motionPreference.matches?"read":"paused";
  const fill = $("progress").children[chapter].firstElementChild;
  const c=cards[chapter];
  const pages=c.id==="circuit"?mapPages(c.trail):1;
  if(c.id==="circuit"){
    fillMapPage(scene,c,page,entering);
    fitNames(scene);
  }
  chapterClock = fill.animate([{transform:"scaleX("+page/pages+")"},{transform:"scaleX("+(page+1)/pages+")"}],
    {duration:storyPageDuration(c,scene,page),fill:"both",easing:"linear"});
  chapterClock.onfinish = () => {
    if(page+1<pages) startStoryScene(scene,page+1);
    else if (chapter + 1 < cards.length) showChapter(chapter + 1);
    else { storyFinished = true; syncStoryPlayback(); openStoryGallery(); }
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
  if (manualPause) {
    for(const animation of activeScene?.querySelector(".map-camera")?.getAnimations() || [])animation.cancel();
    alignDeck();
  }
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
  keepProgressVisible();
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
document.fonts.addEventListener("loadingdone", () => {
  for (const scene of sceneCache.values()) {
    measuredScenes.delete(scene);
    if (scene.hasAttribute("data-near") && !scene.hidden && $("story-dialog").open) fitNames(scene);
  }
});
function isStoryControl(target){
  return Boolean(target.closest("a, button, input, select, textarea, summary, [role=button]"));
}
function seekStoryGroup(at){
  if(at<chapterClock.currentTime){
    // Finished CSS animations can drop out of getAnimations(). Recreate their timelines before rewinding.
    activeScene.dataset.reveal="queued";
    activeScene.getAnimations({subtree:true});
    activeScene.dataset.reveal="paused";
  }
  for(const effect of activeScene.getAnimations({subtree:true}))effect.currentTime=at;
  chapterClock.currentTime=at;
  syncStoryPlayback();
}
function turnStory(direction){
  if(direction<0){
    // Rewinding gives the reader control until they explicitly resume playback.
    manualPause=true;
    syncStoryPlayback();
  }
  const c=cards[chapter];
  if(c.id==="circuit"){
    const target=Number(activeScene.dataset.trailPage)+direction;
    if(target>=0 && target<mapPages(c.trail)){
      startStoryScene(activeScene,target);
      return;
    }
  }else if(!motionPreference.matches && activeScene.dataset.reveal!=="read"){
    const now=Number(chapterClock.currentTime);
    const groups=sceneGroups.get(activeScene);
    const current=groups.findLastIndex(group=>group.start<=now+1);
    const target=direction>0?groups.find(group=>group.end>now+1):groups[current-1];
    if(target){
      seekStoryGroup(target.end);
      return;
    }
  }
  if(direction<0){
    if(chapter>0)showChapter(chapter-1,true);
  }
  else if(chapter+1<cards.length)showChapter(chapter+1);
  else if(chapterClock && !storyFinished)chapterClock.finish();
}
function turnAt(clientX){
  const bounds=reel.getBoundingClientRect();
  turnStory(clientX<bounds.left+bounds.width/2?-1:1);
}
reel.addEventListener("click",event=>{
  if(!isStoryControl(event.target) && !window.getSelection()?.toString())turnAt(event.clientX);
});
// The scroller follows the finger and snaps natively. A stationary tap produces
// the same click as a mouse. The browser suppresses that click after a drag.
storyStage.addEventListener("touchstart",()=>{
  touching=true;
  touchOrigin=chapter;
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
  if(delta){event.preventDefault();turnStory(delta);}
});
$("data-info").onclick=()=>$("data-dialog").showModal();
installFinder();
updatePlayers();
const initialParams=new URLSearchParams(location.search);
const openSocialCard=initialParams.has("card") && (initialParams.has("player") || initialParams.has("archive"));
if(initialParams.has("archive")){
  $("search-dialog").showModal();
  prepareFinderFilters();
  openArchive(initialParams.get("archive"),!openSocialCard).finally(()=>{if($("reader").hidden && !$("story-dialog").open)initializeLanding();});
} else {
  const sample=examples.find(p=>p.key===initialParams.get("player"));
  if (sample?.url) {
    const requestedUrl=location.href;
    const loadSample=async()=>{
      const generation=searchGeneration;
      try{
        const response=await fetch(sample.url,{signal:AbortSignal.timeout(20000)});
        if(!response.ok)throw Error();
        const data=await response.json();
        if(generation!==searchGeneration || location.href!==requestedUrl)return;
        Object.assign(sample,data);
        if($("search-dialog").open)$("search-dialog").close();
        switchProfile(sample.key,undefined,!openSocialCard);
      }catch{
        if(generation!==searchGeneration || location.href!==requestedUrl)return;
        initializeLanding();
        if(!$("search-dialog").open)$("search-dialog").showModal();
        prepareFinderFilters();
        offerRetry("This season couldn’t load. Check your connection and try again.",loadSample);
      }
    };
    loadSample();
  } else if (sample) switchProfile(sample.key,undefined,!openSocialCard);
  else {
    initializeLanding();
    if(initialParams.has("player")){
      $("search-dialog").showModal();
      prepareFinderFilters();
      $("lookup-status").textContent="We couldn’t find this season. Search for the player again.";
    }
  }
}
