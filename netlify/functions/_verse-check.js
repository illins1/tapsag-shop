// Only verses from the site's own library may be saved, emailed or texted as Scripture.
const VERSES = require('./_verses.json');
const known = new Set(VERSES.map((v) => v.r + '\n' + v.t));
const isLibraryVerse = (ref, text) => known.has(String(ref || '') + '\n' + String(text || ''));
const NOT_IN_LIBRARY = 'Please choose a verse from the Scripture list.';
module.exports = { isLibraryVerse, NOT_IN_LIBRARY };
