const test = require("node:test")
const assert = require("node:assert/strict")
const root = process.cwd()+"/src/centre/"
const { documentSchema, publicationProblem } = require(root+"schema")
const { initial, effective, published } = require(root+"schedule")
const at = offset => Date.UTC(2027, 0, 1) + offset
const iso = offset => new Date(at(offset)).toISOString()
const windowed = {enabled:true,startsAt:iso(10),endsAt:iso(20)}
const theme = {id:"daily",name:"Daily",enabled:true,tokens:{}}

test("unpublished draft and archived content never leave the public snapshot",()=>{
  const version = initial()
  version.draft.heroes[0].title="Private"
  version.live.heroes[1].archived=true
  const publicView=published(version,at(1))
  assert.deepEqual(publicView.document.heroes.map(row=>row.title),["Rose"])
  assert.doesNotMatch(JSON.stringify(publicView),/Private|Earth|actor|scheduledAt/)
})

test("publishing uses a fixed scheduled version and strict end boundaries",()=>{
  const version=initial()
  version.scheduled=structuredClone(version.draft)
  version.scheduled.heroes[0].title="Scheduled"
  version.scheduledAt=iso(2)
  version.draft.heroes[0].title="Later"
  assert.equal(published(version,at(1)).next,at(2))
  assert.equal(published(version,at(2)).document.heroes[0].title,"Scheduled")
  assert.equal(effective(version,at(2)).draft.heroes[0].title,"Later")
  assert.equal(effective(version,at(2)).scheduled,null)
})

test("seasonal priority, disable switch, expiration and previous theme",()=>{
  const version=initial()
  const doc=version.live
  doc.themes.push(theme,{...theme,id:"seasonal",tokens:{primary:"#222222"}})
  doc.seasonals.push({...windowed,id:"event",themeId:"seasonal",name:"Event"})
  doc.heroes[1].seasonalId="event"
  assert.equal(publicationProblem(documentSchema.parse(doc)),undefined)
  const view=n=>published(version,at(n))
  assert.equal(view(9).next,at(10))
  assert.equal(view(9).document.themes[0].id,"daily")
  assert.equal(view(10).document.themes[0].id,"seasonal")
  assert.equal(view(10).document.heroes.length,2)
  assert.equal(view(10).next,at(20))
  assert.equal(view(20).document.themes[0].id,"daily")
  assert.equal(view(20).document.heroes.length,1)
  doc.seasonalEnabled=false
  assert.equal(view(11).document.themes[0].id,"daily")
  doc.themes.push({...theme,id:"overlap"})
  assert.match(publicationProblem(doc),/overlap/)
})

test("invalid destinations, media, colours, executable text and duplicate identifiers are rejected",()=>{
  const doc=initial().draft
  for(const patch of [
    {href:"//example.com"},{href:"/lk/../admin"},{href:"/lk/%2f%2fredirect"},{href:"javascript:alert(1)"},
    {image:"https://example.com/asset.png"},{image:"/hero/photo.svg"},{video:"/hero/invalid.png"},
    {color:"red;position:absolute"},{title:"<b>"},{id:"earth"},{startsAt:iso(3),endsAt:iso(3)},
  ]) assert.equal(documentSchema.safeParse({...doc,heroes:[{...doc.heroes[0],...patch},doc.heroes[1]]}).success,false)
  assert.equal(documentSchema.safeParse({...doc,themes:[{...theme,tokens:{text:"#FFFFFF"}}]}).success,false)
})
