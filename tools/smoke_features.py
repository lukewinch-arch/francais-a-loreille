# Tries Voice Coach and Silent practice in a phone-sized Chrome, speaking with Pierre's own clips through a pretend microphone.
# Usage: python3 tools/smoke_features.py [folder for screenshots]
# Needs the repo served locally: python3 -m http.server 8765 (run in the repo root), and pip install playwright.
import asyncio,json,sys,time
from playwright.async_api import async_playwright
OUT=sys.argv[1] if len(sys.argv)>1 else "/tmp"
U="http://localhost:8765/"
C=json.load(open("course.json")); L={l["id"]:l for v in C["levels"] for u in v["units"] for l in u["lessons"] if not l.get("planned")}
A11=[l for l in C["levels"][0]["units"][0]["lessons"]]
FR={i["en"]:i["fr"] for l in L.values() for i in l["items"]}; SIT={c["prompt"]:c["fr"] for l in L.values() for c in l["combos"]}
# the microphone hears the right answer to the question on screen, or window.sayInstead, starting half a second after it opens
MIC="""()=>{navigator.mediaDevices.getUserMedia=async()=>{const a=await import('./js/audio.js'),e=await import('./js/engine.js');
 const c=e.indexCourse(await (await fetch('course.json')).json());const ac=new AudioContext({sampleRate:24000}),d=ac.createMediaStreamDestination();
 const n=ac.createOscillator(),g=ac.createGain();g.gain.value=0.0005;n.connect(g).connect(d);n.start();
 const L=c.lessons,q=document.querySelector('#kEn').textContent,all=[...L.flatMap(l=>l.items.map(i=>[i.en,i.fr])),...L.flatMap(l=>l.combos.map(x=>[x.prompt,x.fr]))],hit=all.find(x=>x[0]===q);
 const t=window.sayInstead||(hit&&hit[1]);window.sayInstead='';if(t){const u=await a.clipsUrl([e.clipKey('a',c.say('a',t))]);const b=await ac.decodeAudioData(await (await fetch(u)).arrayBuffer());const s=ac.createBufferSource();s.buffer=b;s.connect(d);s.start(ac.currentTime+0.5);}
 return d.stream}}"""
fails=[]
def ok(c,m):
  print(("ok   " if c else "FAIL ")+m)
  if not c: fails.append(m)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--autoplay-policy=no-user-gesture-required","--no-sandbox"])
    cx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=2,is_mobile=True,has_touch=True); pg=await cx.new_page(); errs=[]
    pg.set_default_timeout(20000)
    pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m:errs.append(m.text) if m.type=="error" else None)
    shot=lambda n:pg.screenshot(path=f"{OUT}/{n}.png")
    state=lambda:pg.evaluate("JSON.parse(localStorage.getItem('fo-progress-v2'))")
    wide=lambda:pg.evaluate("document.documentElement.scrollWidth>innerWidth")
    async def setup(s):
      await pg.goto(U); await pg.evaluate("s=>s?localStorage.setItem('fo-progress-v2',JSON.stringify(s)):localStorage.clear()",s); await pg.reload(); await pg.wait_for_selector(".lesson"); await pg.evaluate(MIC)
    now=int(time.time()*1000); day=86400000
    # --- progress saved by the version before this one
    await setup({"v":2,"updatedAt":now,"done":{"f1":now-3*day,"f5":now-day},"srs":{"f1a":{"box":2,"due":now-9,"scores":[95]},"f5a":{"box":3,"due":now+day,"scores":[40,92]},"f5b":{"box":1,"due":now-5}},"current":None,"coach":{"sessions":2,"last":now-day},"settings":{"pause":1,"showFr":True}})
    ok(await pg.is_enabled("#coachBtn") and await pg.is_enabled("#readBtn"),"both cards open"); await shot("home"); ok(not await wide(),"home fits the screen")
    await pg.click("#coachBtn"); await pg.wait_for_selector("#ladder:not([hidden])"); await shot("ladder")
    ok(await pg.locator("#vLines .lesson").count()==len(L),"one set per recorded lesson, all open"); ok(not await wide(),"ladder fits the screen")
    ok("1/10" in await pg.inner_text("#vLines"),"old scores show on the ladder")
    # --- a new learner: a set from scratch
    await setup(None); await pg.click("#coachBtn"); ok(await pg.is_disabled("#vMix"),"no Quick mix before a set is started")
    await pg.click("#vNext")
    await pg.wait_for_selector("#kGate:not([hidden])"); await pg.click("#kGet"); await pg.wait_for_selector("#kBody:not([hidden]) #kEn:not(:empty)",timeout=60000)
    async def speak():
      await pg.wait_for_function("!document.querySelector('#kResult').hidden || document.querySelector('#kMic').matches('.ready,.listening')")
      if await pg.is_hidden("#kResult") and "listening" not in await pg.get_attribute("#kMic","class"): await pg.click("#kMic")
      await pg.wait_for_function("!document.querySelector('#kResult').hidden || document.querySelector('#kNote').textContent",timeout=60000)
      return await pg.inner_text("#kNum")+" heard "+await pg.inner_text("#kHeard") if await pg.is_visible("#kResult") else "note: "+await pg.inner_text("#kNote")
    kinds=[]; missed=None
    for n in range(40):
      if await pg.is_visible("#done"): break
      kind=await pg.inner_text("#kKind"); en=await pg.inner_text("#kEn"); teach="NEW" in kind.upper()
      fr=next(i["fr"] for i in L["f1"]["items"] if i["en"]==en)
      if teach and n==0: await shot("teach"); ok(await pg.inner_text("#kTeach")==fr,"a new phrase shows its French")
      if not teach and len([k for k in kinds if k=="recall"])==0: await shot("recall"); ok(await pg.is_hidden("#kTeach") and fr not in await pg.inner_text("#coach"),"recall shows no French")
      wrong=not teach and missed is None and "ONCE" not in kind.upper()
      if wrong: await pg.evaluate("()=>{window.sayInstead='Il est sous le lit.'}")
      got=await speak()
      if wrong: missed=en; await shot("result")
      kinds.append("teach" if teach else "again" if "ONCE" in kind.upper() else "recall"); print("    ",kinds[-1],"|",en,"|",got)
      await pg.click("#kNext"); await pg.wait_for_timeout(120)
    ok(kinds.count("teach")==10 and kinds.count("recall")==10 and kinds.count("again")>=1,f"10 taught, 10 asked, misses come back ({kinds.count('again')})")
    await shot("set-done"); print("    ",await pg.inner_text("#dText"))
    s=await state(); right=sum(1 for i in s["coach"]["items"].values() if i.get("right")); ok(right>=8,f"{right} of 10 recorded as right"); ok(s["srs"]=={},"listening record untouched")
    await pg.click("#dHome"); ok(await pg.is_visible("#ladder"),"back to the ladder"); ok("A1.1 · 2" in await pg.inner_text("#vNextK") or "2" in await pg.inner_text("#vNextK"),"next set suggested: "+await pg.inner_text("#vNextK"))
    ok(await pg.is_enabled("#vMix"),"Quick mix open"); await pg.click("#vMix"); await pg.wait_for_function("document.querySelector('#kCount').textContent.includes('/')"); print("     quick mix",await pg.inner_text("#kCount")); await pg.click("#kExit")
    # --- the checkpoint
    rec={i["id"]:{"box":2,"due":now+day,"scores":[95],"right":now} for l in A11 for i in l["items"]}
    await setup({"v":2,"coach":{"items":rec,"checks":{}},"srs":{},"done":{}}); await pg.click("#coachBtn"); await pg.locator(".check-row").scroll_into_view_if_needed(); await shot("ladder-check")
    await pg.click(".check-row"); await pg.wait_for_selector("#kEn:not(:empty)")
    for n in range(10):
      q=await pg.inner_text("#kEn"); await pg.wait_for_function("document.querySelector('#kMic').matches('.ready,.listening')")
      if n==0: await shot("checkpoint"); ok(SIT[q] not in await pg.inner_text("#coach"),"checkpoint shows no French")
      print("     checkpoint |",q,"|",await speak()); await pg.click("#kNext"); await pg.wait_for_timeout(120)
    print("    ",await pg.inner_text("#dText")); await shot("checkpoint-done"); s=await state(); ok(s["coach"]["checks"]["A1.1"]["passed"]>0,"checkpoint passed and saved")
    await pg.click("#dHome"); ok(await pg.locator(".can-ticks li").count()==len(set(C["levels"][0]["units"][0]["canDo"])),"can-dos ticked"); await pg.click("#vExit")
    # --- Silent practice, with no signal
    await setup(None); await pg.evaluate("navigator.serviceWorker.ready"); await pg.wait_for_timeout(1500); await cx.set_offline(True); await pg.reload(); await pg.wait_for_selector(".lesson"); errs[:]=[e for e in errs if "ERR_INTERNET" not in e]
    await pg.evaluate("()=>{window.played=0;const p=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.played++;return p.call(this)}}")
    await pg.click("#readBtn"); await shot("read-start"); await pg.click("#rBody >> text=Start")
    async def play_through(tag):
      seen=[]; flips=0
      for n in range(80):
        if await pg.is_visible("#done"): return seen
        if await pg.locator(".slots").count():
          en=await pg.inner_text("#rBody .k-en"); seen.append("build")
          sol=await pg.evaluate("""async en=>{const e=await import('./js/engine.js'),r=await import('./js/read-core.js');const c=e.indexCourse(await (await fetch('course.json')).json()),ix=r.readIndex(c);const it=Object.values(c.item).find(i=>(i.readEn||i.en)===en);return r.tokens(it.fr).map(ix.plain)}""",en)
          if seen.count("build")==1: await shot(tag+"-build")
          if seen.count("build")==2:
            all_=await pg.locator(".tiles .tile").count()
            for i in range(all_): await pg.locator(".tiles .tile:not(.used)").first.click()
            await pg.click(".r-foot .btn"); await shot(tag+"-build-wrong"); ok(await pg.locator(".k-result.wrong").count()==1,"using every tile is marked wrong")
          else:
            for w in sol: await pg.locator(".tiles .tile:not(.used)").get_by_text(w,exact=True).first.click()
            if seen.count("build")==1: await shot(tag+"-build-full")
            await pg.click(".r-foot .btn"); ok(await pg.locator(".k-result.right").count()==1,"solved: "+" ".join(sol))
          ok(not await wide(),"fits the screen")
        elif await pg.locator(".talk").count():
          seen.append("story"); await pg.locator(".line-btn").first.click(); ok(await pg.locator(".tr:visible").count()==1,"tapping a line shows its English"); await shot(tag+"-story"); await pg.click("#rBody >> text=Now fill"); await shot(tag+"-gap"); continue
        elif await pg.locator(".opt").count():
          seen.append("gap" if await pg.locator(".hole").count() else "quick"); await pg.locator(".opt").first.click()
          if seen.count("quick")==1 and seen[-1]=="quick": await shot(tag+"-quick")
          ok(await pg.locator(".opt.ok").count()==1,seen[-1]+": the right answer is shown") if seen.count(seen[-1])==1 else None
        await pg.locator("#rBody > .btn.wide").last.click()
      return seen
    seen=await play_through("read"); print("    ",{k:seen.count(k) for k in set(seen)}); await shot("read-done")
    ok(seen.count("build")==6 and seen.count("quick")==8 and seen.count("story")==1 and seen.count("gap")>=2,"Mix has a bit of each, with no signal")
    ok(await pg.evaluate("window.played")==0,"no sound was played"); s=await state(); ok(s["srs"]=={} and s["coach"]["items"]=={} and len(s["read"]["items"])>10,"only its own record changed")
    await cx.set_offline(False)
    for mode,unit in (("Rule quick-fire","A2.1"),("Read the story","A2.4"),("Build the sentence","A2.5")):
      await pg.click("#dCoach"); await pg.click(f".mode:has-text('{mode}')"); await pg.select_option("#rUnit",unit); await pg.click("#rBody >> text=Start"); seen=await play_through("one"); print("    ",mode,unit,{k:seen.count(k) for k in set(seen)}); ok(len(seen)>3,mode+" on its own")
    ok(not errs,f"no errors in the page {errs[:3]}"); await b.close()
  print("ALL PASSED" if not fails else f"{len(fails)} FAILED: {fails}"); sys.exit(1 if fails else 0)
asyncio.run(main())
