export async function exploreSample(page) {
  await page.getByRole("checkbox", { name: "Don’t show again" }).check();
  await page.getByRole("button", { name: "Explore sample map" }).click();
}

export function readActiveModel(page) {
  return page.evaluate(async () => {
    const result = (request) =>
      new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    const db = await result(indexedDB.open("objectify"));
    try {
      const tx = db.transaction(["models", "settings"]);
      const id = await result(tx.objectStore("settings").get("active"));
      return await result(tx.objectStore("models").get(id));
    } finally {
      db.close();
    }
  });
}
