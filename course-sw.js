// course-sw.js — takes itself away.
//
// Until courses had an address of their own (courses.agri-barn.com), this
// worker made course files part of agri-barn.com, and kept a sign-in to fetch
// them with. Browsers that played a course then still have it, so this stands
// in its place: it removes what it kept, and itself. The page does the same
// (retireCourseWorker() in core.js, and course.html), sooner. What took its
// place is course-files-sw.js.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil((async () => {
  await caches.delete("course-files-v1");
  indexedDB.deleteDatabase("course-sw");
  await self.registration.unregister();
})()));
