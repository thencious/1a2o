// Dispatch a real touch sequence so that Chromium also generates its
// delayed contextmenu and compatibility click, as Android WebView does.
export async function touchGestures(page) {
  const session = await page.context().newCDPSession(page);
  const send = (type, point) =>
    session.send("Input.dispatchTouchEvent", {
      type,
      touchPoints: point ? [point] : [],
    });
  const start = async (row) => {
    await row.scrollIntoViewIfNeeded();
    const box = await row.boundingBox();
    const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await send("touchStart", point);
    return point;
  };
  return {
    async hold(row) {
      await start(row);
      await page.waitForTimeout(810);
      await send("touchEnd");
    },
    async swipe(row) {
      const { x, y } = await start(row);
      await send("touchMove", { x, y: y - 45 });
      await page.waitForTimeout(500);
      await send("touchEnd");
    },
  };
}
