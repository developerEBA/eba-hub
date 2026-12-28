"""Isolated representative DOM/CSS fixture; no sign-in, network or staff data.
Run: python scripts/verify-workspace-dark-contrast.py (Playwright + Chromium).
"""
from pathlib import Path
import os, subprocess
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent.parent
paths=['src/app/dashboard/dashboard.css','src/app/dashboard/workspace-dark-contrast.css','src/app/dashboard/calendar/calendar.css','src/app/dashboard/approvals/reviewer-feedback.module.css']
def css(old=False):
    return '\n'.join((subprocess.check_output(['git','show',f'{os.environ.get("DARK_CONTRAST_BASE","be97b4ef3adf7d70011aad8f40d8b5e5edf42217")}:{p}'],cwd=ROOT,text=True) if old and not p.endswith('workspace-dark-contrast.css') else '' if old else (ROOT/p).read_text()).replace(':global([data-theme="dark"])','[data-theme="dark"]') for p in paths)
overview='''<section class="eba-overview__card overview-meetings-card"><header><h2>Upcoming Meetings</h2><a href="#">View all</a></header>
<ul class="overview-meetings"><li class="overview-meeting overview-meeting--private"><a class="overview-meeting__details" href="#"><strong>Private appointment</strong><span>Private entry · 29 Dec · 10 AM</span></a></li>
<li class="overview-meeting"><a class="overview-meeting__details" href="#"><strong>Team meeting</strong><span>29 Dec · 11 AM</span></a><div class="overview-meeting__people"><span class="overview-meeting__more">+4</span></div><div class="overview-meeting__action"><span class="overview-meeting__phase">Upcoming</span><a class="overview-meeting__join" href="#">Join</a></div></li><li class="overview-meeting"><span class="overview-meeting__pending">Not ready</span></li></ul></section>'''
calendar='''<section class="eba-calendar"><div class="cal-month"><button class="cal-month-day" aria-pressed="true" data-selected="true"><strong>29</strong><span class="cal-month-dots"><i></i><i data-kind="private"></i></span></button></div><section class="cal-selected-day"><header><h2>29 December</h2></header><article class="cal-private-event"><span class="cal-private-event__time">10 AM</span><div><strong>Private meeting</strong><span class="cal-event-badge cal-event-badge--private">Private entry</span></div></article><article class="cal-meeting-wrap"><button class="cal-meeting"><span class="cal-meeting__time">11 AM</span><strong>Team meeting</strong></button></article></section><div class="cal-details"><h3>Meeting details</h3><dl><div><dt>Organiser</dt><dd>QA tester</dd></div></dl><p class="cal-details__agenda">Agenda</p></div></section>'''
approval='''<section class="eba-approvals"><section class="eba-approvals__list"><ul><li><a href="#"><span class="eba-approvals__row-title"><strong>Unselected request</strong><span class="eba-approvals__badge" data-status="pending">Pending</span></span><span>Department</span></a></li><li><a aria-current="page" href="#"><span class="eba-approvals__row-title"><strong>Selected request</strong><span class="eba-approvals__badge" data-status="approved">Approved</span></span><span>Department</span><span>29 Dec</span></a></li></ul></section><section class="eba-approvals__detail"><div class="eba-approvals__message"><h3>Submission notes</h3><p>Test message</p></div><section class="saved"><h3>Reviewer feedback</h3><ul class="assets"><li><span>Voice note.webm</span><a href="#">Download</a></li></ul></section><form class="eba-approvals__confirmation"><fieldset class="editor"><legend>Private reviewer feedback</legend><p>Record a voice note.</p><div class="controls"><button>Record voice note</button><label class="picker">Attach file<input type="file"></label></div><ul class="assets"><li><span>Voice note.webm</span><button>Remove</button></li></ul></fieldset></form></section></section>'''
checks={'overview':['.overview-meeting--private strong','.overview-meeting--private .overview-meeting__details > span','.overview-meeting:nth-child(2) strong','.overview-meeting__phase','.overview-meeting__more','.overview-meeting__join','.overview-meeting__pending'],'calendar':['.cal-month-day strong','.cal-private-event strong','.cal-private-event__time','.cal-event-badge--private','.cal-meeting strong','.cal-meeting__time','.cal-details dt','.cal-details dd','.cal-details__agenda'],'approvals':['.eba-approvals__list li:first-child strong','.eba-approvals__list li:first-child a > span:last-child','.eba-approvals__list li:last-child strong','.eba-approvals__list li:last-child a > span:last-child','.eba-approvals__message p','.saved .assets span','.saved a','.editor legend','.editor p','.controls button','.editor .assets span','.editor .assets button']}
def fixture(mode,section,body,style):
    return f'<html data-theme="{mode}"><head><style>{style}\n.eba-dashboard{{min-height:100vh}} .eba-dashboard__main{{padding:1rem}}</style></head><body><div class="eba-dashboard" data-section="{section}"><main class="eba-dashboard__main">{body}</main></div></body></html>'
def score(page, selector):
    return page.locator(selector).first.evaluate('''el=>{const rgb=s=>s.match(/[\\d.]+/g)?.map(Number);const color=rgb(getComputedStyle(el).color);let bg;for(let x=el;x;x=x.parentElement){const c=rgb(getComputedStyle(x).backgroundColor);if(c&&c[3]!==0){bg=c;break}}bg ||= [255,255,255];const lum=c=>c.slice(0,3).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);return {ratio:(Math.max(lum(color),lum(bg))+.05)/(Math.min(lum(color),lum(bg))+.05),color,bg}}''')
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_BIN','/usr/bin/chromium'),args=['--no-sandbox'])
    page=browser.new_page()
    for width in [1363,390,320]:
        page.set_viewport_size({'width':width,'height':900})
        for section,body in [('overview',overview),('calendar',calendar),('approvals',approval)]:
            page.set_content(fixture('dark',section,body,css()))
            for sel in checks[section]:
                r=score(page,sel)
                assert r['ratio']>=4.5,(width,section,sel,r,page.locator(sel).first.evaluate('el=>{let a=[];for(let x=el;x;x=x.parentElement)a.push([x.tagName,x.className,getComputedStyle(x).backgroundColor]);return a}'))
            # Isolated cards themselves must fit their containing workspace.
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,section,'overflow')
            if width==1363:
                page.set_content(fixture('light',section,body,css(True)))
                prior=[score(page,s) for s in checks[section]]
                page.set_content(fixture('light',section,body,css()))
                assert [score(page,s) for s in checks[section]]==prior,(section,'light colours changed')
            print(f'{width}px {section}: text contrast >= 4.5 and no horizontal overflow')
    browser.close()
