# Plays one lesson through in a phone-sized Chrome. Usage: python3 tools/smoke.py "Bonjour et politesse"
# Needs the repo served locally: python3 -m http.server 8765 (run in the repo root), and pip install playwright.
import asyncio,sys,time
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path="/usr/bin/google-chrome",args=["--autoplay-policy=no-user-gesture-required","--no-sandbox"])
    cx=await b.new_context(viewport={"width":412,"height":915},device_scale_factor=2,is_mobile=True,has_touch=True); pg=await cx.new_page(); errs=[]
    pg.on("pageerror",lambda e:errs.append(str(e))); pg.on("console",lambda m:errs.append(m.text) if m.type=="error" else None)
    U="http://localhost:8765/"; await pg.goto(U)
    now=int(time.time()*1000)
    await pg.evaluate("s=>localStorage.setItem('fo-progress-v2',JSON.stringify(s))",{"v":2,"updatedAt":now,"done":{"f1":now-9,"f2":now-8},"srs":{"f1a":{"box":1,"due":now-9}},"current":None,"settings":{"pause":1,"showFr":True}})
    await pg.reload(); await pg.wait_for_selector(".lesson")
    print("next:",await pg.inner_text("#primaryK"))
    await pg.locator("details.rules").first.locator("summary").click()
    await pg.locator("details.rules").first.screenshot(path="/tmp/rules.png")
    print("overflow:",await pg.evaluate("document.documentElement.scrollWidth>innerWidth"),"rule cards:",await pg.locator(".rule").count())
    await pg.locator(".lesson",has_text=sys.argv[1]).click()
    await pg.wait_for_function("document.querySelector('#audio').currentTime>0.5",timeout=30000)
    print("minutes:",round(await pg.evaluate("document.querySelector('#audio').duration")/60,1))
    seen=[]
    for _ in range(110):
      k=await pg.inner_text("#pKind")
      if "RULE" in k.upper() and "CHECK" not in k.upper() and not seen:
        await pg.evaluate("document.querySelector('#audio').currentTime+=33"); await pg.wait_for_timeout(500); await pg.screenshot(path="/tmp/rule-step.png"); seen.append(1)
      if await pg.is_visible("#done"): break
      await pg.click("#bSkip"); await pg.wait_for_timeout(60)
    print("reached end:",await pg.is_visible("#done"),"| errors:",errs); await b.close()
asyncio.run(main())
