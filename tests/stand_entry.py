"""Reach the lobby through the same entrance as a viewer on a fresh page."""


def enter_stand(page, *, keyboard=False):
    """Wait for the app (including the single-file loader), then enter once."""
    button = page.locator('#home[data-entry] #enterStand:enabled')
    button.wait_for(state='visible', timeout=20000)
    if keyboard:
        page.keyboard.press('Enter')
    elif page.evaluate('navigator.maxTouchPoints > 0'):
        button.tap()
    else:
        button.click()
    # The live controls may be laid out while the 3D camera is moving.
    page.locator('#home:not([data-entry]):not([data-travel]) #tunePlatform').wait_for(state='visible')
