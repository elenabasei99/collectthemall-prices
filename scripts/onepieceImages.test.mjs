import test from 'node:test';
import assert from 'node:assert/strict';
import { matchOnePieceImages } from './onepieceImages.mjs';

const card = (id, name, file, set = 'OP18-031') => ({ card_image_id: id, card_name: name, card_set_id: set, card_image: `https://x/static/${file}` });
const product = (productId, name, number) => ({ productId, name, imageUrl: 'u', extendedData: [{ name: 'Number', value: number }] });

test('a labelled version using the normal card\'s picture code takes the TCGplayer picture', () => {
  const sets = { 'OP-18': [card('OP18-031', 'Nico Robin', 'a.jpg'), card('OP18-031_p1', 'Nico Robin (Alternate Art)', 'b.jpg'), card('OP18-031', 'Nico Robin (Manga)', 'c.jpg')] };
  const groups = [{ products: [product(1, 'Nico Robin', 'OP18-031'), product(2, 'Nico Robin (Manga)', 'OP18-031')] }];
  assert.deepEqual(matchOnePieceImages(sets, groups), { 'c.jpg': 2 });
});

test('versions with their own picture code, or only one version, are left alone', () => {
  const sets = { 'OP-18': [card('OP18-061', 'Iceburg', 'a.jpg'), card('OP18-061_p1', 'Iceburg (Alternate Art)', 'b.jpg'), card('OP18-119_p1', 'Shamrock (Alternate Art)', 'c.jpg'), card('OP18-119_p1', 'Shamrock (Alternate Art) (Gold)', 'd.jpg')] };
  const groups = [{ products: [product(1, 'Iceburg (Alternate Art)', 'OP18-061'), product(2, 'Shamrock (Alternate Art) (Gold)', 'OP18-119')] }];
  assert.deepEqual(matchOnePieceImages(sets, groups), {});
});

test('no match, or two TCGplayer products with the same name, keeps OPTCG\'s picture; a failed set is skipped', () => {
  const sets = { 'OP-18': [card('OP18-084', 'Gunko', 'a.jpg'), card('OP18-084', 'Gunko (SP)', 'b.jpg')], 'OP-17': null };
  assert.deepEqual(matchOnePieceImages(sets, [{ products: [] }]), {});
  const twice = [{ products: [product(1, 'Gunko (SP)', 'OP18-084'), product(2, 'Gunko (SP)', 'OP18-084')] }];
  assert.deepEqual(matchOnePieceImages(sets, twice), {});
});

test('a label that is part of the name does not make the normal card a fix', () => {
  const sets = { 'OP-18': [card('OP18-049', 'Bon Kurei(Bentham)', 'a.jpg', 'OP18-049'), card('OP18-049', 'Bon Kurei(Bentham) (TR)', 'b.jpg', 'OP18-049')] };
  const groups = [{ products: [product(1, 'Bon Kurei(Bentham)', 'OP18-049'), product(2, 'Bon Kurei(Bentham) (TR)', 'OP18-049')] }];
  assert.deepEqual(matchOnePieceImages(sets, groups), { 'b.jpg': 2 });
});
