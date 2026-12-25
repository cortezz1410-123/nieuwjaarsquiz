/* Automatisch nakijken van open vragen en getallen, zonder browser. */
const {test} = require('node:test'), assert = require('node:assert/strict'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../js/app.js'), 'utf8');
const cut = (a, b) => src.slice(src.indexOf(a), src.indexOf(b));
const {parseNum, gradeText} = new Function(src.match(/const NUMW = .*/)[0] + cut('const NUM_RE', 'function grade(r, q, v)') + ';return {parseNum, gradeText};')();
const JUIST = true, TWIJFEL = null, FOUT = false;

test('open vragen', () => {
  for (const [v, acc, w] of [
    ['Rudolf', 'rudolf', JUIST], ['rudolph', 'rudolf', JUIST], ['Rudofl', 'rudolf', JUIST], ['het is rudolf denk ik', 'rudolf', JUIST],
    ['niet rudolf', 'rudolf', TWIJFEL], ['rudolf dasher', 'rudolf', TWIJFEL], ['maria', 'mario', TWIJFEL], ['Karel de Vijfde', 'karel de vierde', TWIJFEL],
    ['norwegen', 'noorwegen', JUIST], ['kerst man', 'kerstman', JUIST], ['De Kerstman', 'kerstman', JUIST], ['kerstmn', 'kerstman', JUIST],
    ['1945', '1944', FOUT], ['24 december', '25 december', FOUT], ['december', 'november', TWIJFEL], ['Jackson', 'michael jackson', TWIJFEL],
    ['pinguïn', 'pinguin', JUIST], ['appel', 'rudolf', FOUT], ['', 'rudolf', FOUT], ['geen idee', 'rudolf', FOUT], ['iran', 'irak', TWIJFEL], ['geen', 'geen enkele', TWIJFEL],
  ]) assert.equal(gradeText({acc: [acc]}, v), w, `"${v}" bij "${acc}"`);
  assert.equal(gradeText({acc: ['x-mas'], dbt: ['kerst']}, 'kerst zeker'), TWIJFEL);
});
test('vragen met meerdere onderdelen', () => {
  const all = [['caspar', 'casper'], ['melchior'], ['balthasar']];
  assert.equal(gradeText({all}, 'Casper, Melchior en Balthasar'), JUIST);
  assert.equal(gradeText({all}, 'Casper, Melchior en Baltazar'), TWIJFEL);
  assert.equal(gradeText({all}, 'Casper en Melchior'), TWIJFEL);
  assert.equal(gradeText({all}, 'Casper'), FOUT);
});
test('getallen', () => {
  for (const [v, num, w] of [['1.250', 1250, JUIST], ['ongeveer 1 250 km', 1250, JUIST], ['1.250', 1, FOUT], ['3,5', 3.5, JUIST], ['-5 graden', -5, JUIST], ['zeven', 7, JUIST],
    ['1914.', 1914, JUIST], ['10 of 12', 10, TWIJFEL], ['niet 10', 10, TWIJFEL], ['12', 10, FOUT], ['geen idee', 3, FOUT]]) assert.equal(gradeText({num}, v), w, `"${v}" bij ${num}`);
  for (const [v, w] of [['1.250', 1250], ['1.250.000', 1250000], ['-5', -5], ['85.', 85], ['1.25', 1.25], ['12.345,6', 12345.6], ['0,125', 0.125], ['abc', NaN], ['12 50', NaN]]) assert.ok(Object.is(parseNum(v), w), v);
});
