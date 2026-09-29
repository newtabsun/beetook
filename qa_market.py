import time, struct, zlib
from playwright.sync_api import sync_playwright

OUT = '/workspace/_archive/parity/'
IMG = '/tmp/qa_item.png'


def png(path, w=64, h=64):
    raw = b''.join(b'\x00' + bytes([255, 165, 0]) * w for _ in range(h))
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    open(path, 'wb').write(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0)) + chunk(b'IDAT', zlib.compress(raw)) + chunk(b'IEND', b''))


SCROLL_JS = """() => {
  const els = [...document.querySelectorAll('*')].filter(e => { const s = getComputedStyle(e);
    return /(auto|scroll)/.test(s.overflowY) && e.scrollHeight > e.clientHeight + 5; });
  const r = els.map(e => { const before = e.scrollTop; e.scrollTop = before + 200; const after = e.scrollTop;
    return { before, after, gutter: e.offsetWidth - e.clientWidth, sw: getComputedStyle(e).scrollbarWidth }; });
  return r;
}"""


def main():
    png(IMG)
    email = f'qa{int(time.time())}@beetook.test'
    errors = []
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page(viewport={'width': 390, 'height': 844})
        pg.on('pageerror', lambda e: errors.append(str(e)))
        pg.goto('http://localhost:3000/', wait_until='networkidle')
        pg.get_by_text('Sign up', exact=True).first.click()
        time.sleep(1)
        pg.screenshot(path=OUT + 'mob_signup_noscrollbar.png')
        print('signup scroll', pg.evaluate(SCROLL_JS))
        pg.get_by_placeholder('your_name').fill('qa' + email[2:12])
        pg.get_by_placeholder('+251 9…').fill('+251911223344')
        pg.get_by_placeholder('you@example.com').fill(email)
        pw = pg.get_by_placeholder('••••••••')
        for i in range(pw.count()): pw.nth(i).fill('QaPass#12345')
        pg.get_by_placeholder('Repeat your password').fill('QaPass#12345')
        pg.get_by_text('Create account', exact=True).last.click()
        time.sleep(6)
        pg.get_by_text('Profile', exact=True).last.click()
        time.sleep(3)
        pg.screenshot(path=OUT + 'mob_profile_noscrollbar.png')
        print('profile scroll', pg.evaluate(SCROLL_JS))
        pg.get_by_text('Home', exact=True).last.click(); time.sleep(2)
        pg.get_by_text('Market', exact=True).first.click(); time.sleep(3)
        pg.get_by_label('Sell').click(); time.sleep(1)
        with pg.expect_file_chooser() as fc:
            pg.get_by_label('Add photos').click()
        fc.value.set_files(IMG); time.sleep(2)
        pg.get_by_placeholder('Item name').fill('QA Test Lamp')
        pg.get_by_placeholder('Description (condition, size…)').fill('QA listing, will be deleted')
        pg.get_by_label('Price in ETB').fill('250')
        pg.get_by_placeholder('+251 9XX XXX XXX').fill('+251911223344')
        pg.get_by_placeholder('Address (city, area)').fill('Addis Ababa, Bole')
        pg.get_by_text('Yes', exact=True).click()
        pg.get_by_text('List for sale', exact=True).click(); time.sleep(8)
        pg.screenshot(path='/tmp/after_submit.png'); print('body', pg.inner_text('body')[:600].replace('\n',' | '))
        pg.get_by_text('All', exact=True).first.click(); time.sleep(2)
        pg.screenshot(path=OUT + 'mob_market_full.png')
        print('card visible', pg.get_by_text('QA Test Lamp').count(), pg.get_by_text('2,500 coins').count())
        pg.get_by_label('Open QA Test Lamp').click(); time.sleep(2)
        pg.screenshot(path=OUT + 'mob_market_detail.png')
        pg.get_by_label('Back').click(); time.sleep(1)
        pg.get_by_text('My listings', exact=True).click(); time.sleep(1)
        pg.get_by_label('Delete listing').first.click(); time.sleep(3)
        print('after delete', pg.get_by_text('QA Test Lamp').count())
        w = b.new_page(viewport={'width': 390, 'height': 844})
        w.goto('http://localhost:5174/inbox', wait_until='networkidle'); time.sleep(2)
        try:
            w.get_by_text('Market', exact=True).first.click(); time.sleep(2)
        except Exception as e:
            print('web market tab', e)
        w.screenshot(path=OUT + 'web_market_full.png')
        print('email', email, 'pageerrors', errors)
        b.close()


main()
