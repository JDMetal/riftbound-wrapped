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

const seasonCardSizes={"9x16":[1080,1920],"7x8":[1120,1280]};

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

function drawSeasonCard(p,s,art,emblem,format,{edition=true}={}) {
  const compact=format==="7x8";
  const canvas=document.createElement("canvas");
  [canvas.width,canvas.height]=seasonCardSizes[format];
  const ctx=canvas.getContext("2d"), w=1000, h=canvas.height*w/canvas.width;
  ctx.scale(canvas.width/w,canvas.width/w);
  ctx.imageSmoothingQuality="high";
  ctx.textBaseline="top";
  const unit=compact?10:12, pad=unit*5, span=w-2*pad;
  const metaSize=compact?27:32, headerY=4*unit;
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
  const tagFont=compact?29:34, tagH=tagFont+2.5*unit, gap=unit, inset=2*unit;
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
    if (edition) {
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

  function drawSevenByEightLayout() {
    // The portrait and byline share the top spread. Every size below is in the
    // same isotropic canvas coordinate system as the vertical edition.
    const heroTop=edition?98:0, heroEnd=625, artX=459;
    const copyW=art || emblem?artX-pad-24:span;
    const finishes=cardFinishes(p);
    const rule="#baa27766";
    const rankTop=heroEnd-140;
    const artW=w-artX;
    fill(0,0,w,h,base);
    fill(0,heroTop,w,heroEnd-heroTop,gradient(0,0,artX,0,[[0,"#182c3a"],[1,"#122432"]]));
    if(art){
      const focus=s.illustration.exportFocus || [.5,s.illustration.focusY ?? .4];
      imageBox(art,artX,heroTop,artW,heroEnd-heroTop,true,focus);
      fill(artX,heroTop,88,heroEnd-heroTop,gradient(artX,0,artX+88,0,[[0,"#122432"],[1,"#12243200"]]));
    }else if(emblem){
      const cx=artX+artW*.54,cy=(heroTop+heroEnd)/2;
      const glow=ctx.createRadialGradient(cx,cy,20,cx,cy,255);
      glow.addColorStop(0,"#41556b");glow.addColorStop(1,"#172a3a00");
      fill(artX,heroTop,artW,heroEnd-heroTop,glow);
      ctx.beginPath();ctx.arc(cx,cy,184,0,Math.PI*2);
      ctx.strokeStyle="#c1b39744";ctx.lineWidth=1.5;ctx.stroke();
      imageBox(emblem,cx-158,cy-158,316,316);
    }
    if(edition){
      text("Riftbound Wrapped",pad,28,span*.7,39,paper,600,"left",serif);
      const wordmarkRight=pad+ctx.measureText("Riftbound Wrapped").width;
      font(36,600,serif);
      const yearLeft=w-pad-ctx.measureText(p.year).width;
      text(String(p.year),w-pad,30,120,36,gold,600,"right",serif);
      let ruleEnd=yearLeft-24;
      if(p.premierOnly){
        text("Premier",ruleEnd,35,115,26,gold,600,"right",sans);
        ruleEnd-=ctx.measureText("Premier").width+22;
      }
      fill(wordmarkRight+24,50,ruleEnd-wordmarkRight-24,1,rule);
    }

    // Balance two-line names and captions by their measured glyph widths.
    function linesFor(value,width,size,weight,family){
      font(size,weight,family);
      const full=ctx.measureText(value).width;
      const words=value.split(/\s+/);
      let lines=[value],widest=full;
      if(words.length===1 && full>width*1.85){
        const glyphs=Array.from(new Intl.Segmenter(undefined,{granularity:"grapheme"}).segment(value),part=>part.segment);
        const mid=Math.ceil(glyphs.length/2);
        lines=[glyphs.slice(0,mid).join(""),glyphs.slice(mid).join("")];
        widest=Math.max(...lines.map(line=>ctx.measureText(line).width));
      }else if(full>width*1.08){
        for(let i=1;i<words.length;i++){
          const a=words.slice(0,i).join(" "),b=words.slice(i).join(" ");
          const measure=Math.max(ctx.measureText(a).width,ctx.measureText(b).width);
          if(measure<widest){lines=[a,b];widest=measure;}
        }
      }
      const fitted=size*Math.min(1,width/Math.max(1,widest));
      return {lines,size:fitted,height:lines.length*fitted*1.03};
    }
    function writeLines(layout,x,y,width,color,weight,family){
      layout.lines.forEach((line,i)=>text(line,x,y+i*layout.size*1.03,width,layout.size,color,weight,"left",family));
    }
    const name=linesFor(p.name,copyW,83,600,serif);
    const title=linesFor(s.title,copyW,38,600,serif);
    const bylineY=(heroTop+rankTop-name.height-title.height-12)/2;
    writeLines(name,pad,bylineY,copyW,paper,600,serif);
    writeLines(title,pad,bylineY+name.height+12,copyW,gold,600,serif);
    const smallEmblem=art && emblem;
    const rankX=pad+(smallEmblem?103:0);
    if(smallEmblem)imageBox(emblem,pad,rankTop+6,91,96);
    text("WRAPPED RANK",rankX,rankTop+15,copyW-(rankX-pad),26,gold,600,"left",sans);
    text(s.rank,rankX,rankTop+47,copyW-(rankX-pad),43,paper,600,"left",serif);

    const footerY=h-130, statsY=heroEnd+40, statsH=footerY-statsY-33;
    const split=artX, resultX=split+38, resultW=w-pad-resultX;
    const rateW=split-34-pad, single=finishes.length===1;
    const rateY=statsY+(statsH-214)/2;
    const recordText=s.hasRate?record(s.scorecard)+" W–L–D":"No match record listed";
    text("MATCH WIN RATE",pad,rateY,rateW,29,gold,600,"left",sans);
    const rateSize=text(s.hasRate?s.rate:"—",pad,rateY+39,rateW,106,paper,600,"left",serif);

    if(finishes.length){
      fill(split,statsY,1.5,statsH,rule);
      const recordY=rateY+45+rateSize;
      text(recordText,pad,recordY,rateW,33,muted,500,"left",sans);
      if(s.hasRate)drawRecordBar(pad,recordY+52,rateW,8);
      const slot=statsH/finishes.length;
      finishes.forEach(({event,label},i)=>{
        const caption=linesFor(single?event.title:briefEvent(event),resultW,30,500,sans);
        const y=single?rateY:statsY+i*slot+(slot-91-caption.height)/2;
        text(label,resultX,y,resultW,28,gold,600,"left",sans);

        const [place,field]=finishText(event).split(" of ");
        const denominator=field?"of "+field:"";
        font(31,500,sans);
        const suffixWidth=denominator?ctx.measureText(denominator).width+14:0;
        const figureSize=fittedSize(place,resultW-suffixWidth,single?88:55,600,serif);
        ctx.save();ctx.textBaseline="alphabetic";
        const baseline=y+(single?109:76);
        text(place,resultX,baseline,resultW-suffixWidth,figureSize,paper,600,"left",serif);
        const suffixX=resultX+ctx.measureText(place).width+14;
        if(denominator)text(denominator,suffixX,baseline,resultW-(suffixX-resultX),31,muted,500,"left",sans);
        ctx.restore();
        writeLines(caption,resultX,baseline+(single?17:10),resultW,muted,500,sans);
        if(i)fill(resultX,statsY+i*slot,resultW,1,rule);
      });
    }else{
      // With no regional placing the W–L–D breakdown uses the full results band.
      const recordY=rateY+70;
      text(recordText,resultX,recordY,resultW,41,paper,500,"left",sans);
      if(s.hasRate)drawRecordBar(resultX,recordY+66,resultW,8);
      text("No regional finish listed",pad,statsY+statsH-38,span,29,muted,500,"left",sans);
    }
    fill(pad,footerY,span,1.5,rule);
    return footerY+(h-footerY-(badges.length?tagH:metaSize))/2;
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
  const tagY=compact?drawSevenByEightLayout():drawVerticalLayout();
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
function seasonPngName(player,suffix="") {
  return player.name.replace(/[^\p{L}\p{N}]+/gu,"-")+"-Wrapped-"+player.year+(player.premierOnly?"-Premier":"")+suffix+".png";
}
function setSocialSeason(player,summary) {
  for (const card of Object.values(socialSeason?.formats || {})) {
    if (card.url) URL.revokeObjectURL(card.url);
  }
  socialSeason={player,summary,formats:{"9x16":{},"7x8":{}}};
  updateCardFormat();
}

function selectedCardFormat() {
  return document.querySelector('input[name="card-format"]:checked').value;
}

function updateCardFormat() {
  if (!socialSeason) return;
  const format=selectedCardFormat();
  if (socialSeason.player.key!=="import" && /^https?:$/.test(location.protocol)) {
    const url=new URL(location.href);
    if (format==="7x8") url.searchParams.set("card",format);
    else url.searchParams.delete("card");
    if (url.href!==location.href) history.replaceState(null,"",url);
  }
  const card=socialSeason.formats[format];
  renderCardPreview(format,card);
  if (!card.url && !card.preparing && !card.failed) prepareSocialCard(format);
}

function renderCardPreview(format,card) {
  const image=$("card-image"), download=$("card-download"), loading=$("card-loading");
  const [width,height]=seasonCardSizes[format];
  $("season-card").dataset.format=format;
  image.width=width; image.height=height;
  image.hidden=download.hidden=!card.url;
  loading.hidden=Boolean(card.url);
  $("card-retry").hidden=!card.failed;
  loading.firstElementChild.textContent=card.failed?"Your card couldn’t load.":"Preparing your card…";
  if (card.url) {
    image.alt=cardDescription(socialSeason.player,socialSeason.summary);
    image.src=download.href=card.url;
    download.download=seasonPngName(socialSeason.player,format==="7x8"?"-7x8":"");
  } else {
    image.alt="";
    image.removeAttribute("src");
    download.removeAttribute("href");
  }
}

function cardDescription(player,s) {
  const finishes=cardFinishes(player);
  return ["Riftbound Wrapped "+player.year+(player.premierOnly?" · Premier season":""),player.name+", "+s.title,
    "Wrapped Rank: "+s.rank,s.hasRate?"Match Win Rate: "+s.rate+", "+s.scoreLabel:"Match Win Rate unavailable",
    ...(finishes.length?finishes.map(({event,label})=>label+", "+finishText(event)+" at "+event.title):["No regional finish listed"]),...(s.tags.length?s.tags.map(t=>t.label):[s.period])].join(". ")+".";
}

async function prepareSocialCard(format) {
  const state=socialSeason, card=state.formats[format], {player,summary:s}=state;
  card.preparing=true;
  try {
    const [art,emblem]=await Promise.all([socialImage(s.illustration?.src),socialImage(s.emblem),
      document.fonts.load("600 32px Cinzel").catch(()=>[]),document.fonts.load("400 32px Barlow").catch(()=>[])]);
    if (state!==socialSeason) return;
    const canvas=drawSeasonCard(player,s,art,emblem,format);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
    if (!blob) throw new Error("Could not encode the season card");
    if (state!==socialSeason) return;
    card.url=URL.createObjectURL(blob);
  } catch {
    card.failed=true;
  } finally {
    card.preparing=false;
    if (state===socialSeason && selectedCardFormat()===format) renderCardPreview(format,card);
  }
}

document.querySelector(".card-formats").addEventListener("change",updateCardFormat);
$("card-retry").onclick=()=>{
  socialSeason.formats[selectedCardFormat()].failed=false;
  updateCardFormat();
};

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
      const side=Math.max(-1.6,Math.min(1.6,i-center)),distance=Math.abs(side);
      const print=prints[i];
      print.style.transform="perspective(85cqw) translateY("+(distance*2.7)+"cqw) rotateY("+(-side*29)+"deg) scale("+(1-distance*.11)+")";
      print.style.setProperty("--shade",distance*.23);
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
    const canvas=drawSeasonCard(p,s,art,emblem,"9x16",{edition:false});
    canvas.setAttribute("aria-hidden","true");box.replaceChildren(canvas);
  }finally{delete box.dataset.rendering;}
}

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
  const stops=events.map(event=>({event,place:locateTournament(event)}));
  const countries=groups(stops,s=>s.place.code,code=>countryNames.of(code));
  return {stops,countries,frame:trailFrame(stops),unknown:stops.filter(s=>!s.place.code).length};
}
const mapPoint=place=>[(180+place.lon)*2,(84-place.lat)*2];
const worldWidth=720;
const nearestWorldX=(x,center)=>x+worldWidth*Math.round((center-x)/worldWidth);
const routeLift=(dx,dy)=>Math.min(27,Math.hypot(dx,dy)*.15);

function trailFrame(stops){
  const places=stops.map(s=>s.place).filter(p=>p.level);
  if(!places.length)return {wrap:360,x:360,y:160,width:720,height:320};
  // Cut the map in the largest empty longitude gap so Pacific routes stay together.
  const xs=places.map(p=>mapPoint(p)[0]).sort((a,b)=>a-b);
  let gap=xs[0]+worldWidth-xs.at(-1),first=xs[0];
  for(let i=1;i<xs.length;i++){
    if(xs[i]-xs[i-1]>gap){gap=xs[i]-xs[i-1];first=xs[i];}
  }
  const wrap=(first+(worldWidth-gap)/2)%worldWidth;
  let left=Infinity,right=-Infinity,top=Infinity,bottom=-Infinity,previous=null;
  for(const {place} of stops){
    if(!place.level){previous=null;continue;}
    const [raw,y]=mapPoint(place),x=nearestWorldX(raw,wrap);
    left=Math.min(left,x);right=Math.max(right,x);
    top=Math.min(top,y);bottom=Math.max(bottom,y);
    const bounds=atlasPlaces.countryBounds[place.code];
    if(bounds){
      const [west,south,east,north]=bounds;
      // Include nearby country outlines. A local venue in a large country still gets a local map.
      const reach=Math.max(place.lon-west,east-place.lon,place.lat-south,north-place.lat);
      if(place.level==="country" || reach<=15){
        left=Math.min(left,x+2*(west-place.lon));right=Math.max(right,x+2*(east-place.lon));
        top=Math.min(top,(84-north)*2);bottom=Math.max(bottom,(84-south)*2);
      }
    }
    if(place.level==="country"){previous=null;continue;}
    if(previous){
      const dx=nearestWorldX(x,previous[0])-previous[0];
      top=Math.min(top,Math.min(previous[1],y)-routeLift(dx,y-previous[1])/2);
    }
    previous=[x,y];
  }
  return {wrap,x:(left+right)/2,y:(top+bottom)/2,width:Math.max(28,right-left),height:Math.max(18,bottom-top)};
}

function fitTrailCamera(scene,frame,animate=false){
  const camera=scene.querySelector(".map-camera"),svg=camera.ownerSVGElement;
  const w=svg.clientWidth,h=svg.clientHeight;
  if(!w || !h)return;
  const zoom=Math.min(w*.82/frame.width,h*.76/frame.height);
  // Keep the entire route on screen while letting the camera lean towards the active stop.
  const pin=camera.querySelector(".map-pin.active");
  const point=pin?.transform.baseVal.getItem(0).matrix;
  const lean=(delta,size)=>Math.max(-size*.035,Math.min(size*.035,delta*zoom*.14));
  const dx=w/2-zoom*frame.x-(point?lean(point.e-frame.x,w):0);
  const dy=h/2-zoom*frame.y-(point?lean(point.f-frame.y,h):0);
  const next="matrix("+[zoom,0,0,zoom,dx,dy].join(", ")+")";
  const prior=camera.style.transform;
  const before=animate && prior?getComputedStyle(camera).transform:null;
  camera.style.transform=next;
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
  if(camera.style.transform===prior)return;
  for(const animation of camera.getAnimations())animation.cancel();
  camera.style.setProperty("--symbol-scale",1/zoom);
  if(before && before!=="none" && !motionPreference.matches && !manualPause && scene===activeScene){
    camera.animate([{transform:before},{transform:next}],{duration:740,easing:"cubic-bezier(.27,.06,.18,1)"});
  }
}
const atlasResizeObserver=new ResizeObserver(entries=>{
  for(const {target} of entries){
    const scene=target.closest(".chapter-scene");
    if(scene===activeScene)fitTrailCamera(scene,cards[chapter].trail.frame);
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
function mapLayers(scene,trail,current,summary){
  const {stops,countries,frame}=trail;
  const visible=summary?stops:stops.slice(0,current+1);
  const geo=visible.filter(s=>s.place.level);
  const place=summary?null:stops[current].place;
  function point(p){
    const [x,y]=mapPoint(p);
    return [nearestWorldX(x,frame.wrap),y];
  }
  scene.querySelector(".map-labels").innerHTML=countries.map(({value:code,label})=>{
    if(place?.level==="country" && code===place.code)return "";
    const [,lat,lon]=atlasPlaces.countries[code],[x,y]=point({lat,lon});
    return '<g transform="translate('+x+' '+y+')"><text class="map-symbol" y="13">'+esc(label)+'</text></g>';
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
  mapLayers(scene,trail,page,isSummary);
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
    atlasResizeObserver.observe(svg);
    fitTrailCamera(scene,trail.frame,!entering);
  }
}

"use strict";

let chapters = [];
let statsProfile;
function seasonPeriod(p) {
  const from=p.days[0],to=lastOf(p.days);
  return (from===to?date(from):date(from)+" – "+date(to))+", "+p.year;
}
function landing() {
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
  if(key!=="import")url.searchParams.set(data.archive?"archive":"player",key);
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
  item.querySelector(".tag-tip").hidden=false;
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
    template.innerHTML=storyFinal(profile,portraitSummary(profile));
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
  syncLegendWheel(activeScene,running);
  for(const a of activeScene?.querySelector(".map-camera")?.getAnimations() || []){
    if(running && a.playState==="paused")a.play();
    if(!running && a.playState==="running")a.pause();
  }
  if (chapterClock && chapterClock.playState!=="finished") {
    if (running && chapterClock.playState==="paused") chapterClock.play();
    if (!running && chapterClock.playState!=="paused") chapterClock.pause();
  }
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
    {duration:c.id==="circuit"?(page<c.events.length?Math.max(2400,4300-45*c.events.length):6500):Number(scene.dataset.duration),fill:"both",easing:"linear"});
  chapterClock.onfinish = () => {
    if(page+1<pages) startStoryScene(scene,page+1);
    else if (chapter + 1 < cards.length) showChapter(chapter + 1);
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
const openSocialCard=["7x8","4x3"].includes(initialParams.get("card")) && (initialParams.has("player") || initialParams.has("archive"));
if (openSocialCard) document.querySelector('.card-formats input[value="7x8"]').checked=true;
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
