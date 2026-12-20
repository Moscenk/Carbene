CREATE TABLE IF NOT EXISTS substances (
  rowid INTEGER PRIMARY KEY,
  id TEXT NOT NULL UNIQUE,
  name_zh TEXT NOT NULL DEFAULT '',
  name_en TEXT NOT NULL DEFAULT '',
  aliases_json TEXT NOT NULL DEFAULT '[]',
  cas TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT '',
  formula TEXT NOT NULL DEFAULT '',
  mw REAL NOT NULL DEFAULT 0.0,
  smiles TEXT NOT NULL DEFAULT '',
  mp_c TEXT NOT NULL DEFAULT '',
  bp_c TEXT NOT NULL DEFAULT '',
  density TEXT NOT NULL DEFAULT '',
  pka TEXT NOT NULL DEFAULT '',
  solubility TEXT NOT NULL DEFAULT '',
  ghs_json TEXT NOT NULL DEFAULT '',
  ghs_codes_json TEXT NOT NULL DEFAULT '',
  xlogp REAL,
  safety_tips TEXT NOT NULL DEFAULT '',
  typical_uses TEXT NOT NULL DEFAULT '',
  data_source TEXT NOT NULL DEFAULT '',
  tier INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_sub_cas ON substances(cas);
CREATE INDEX IF NOT EXISTS idx_sub_cat_tier ON substances(category, tier);
CREATE INDEX IF NOT EXISTS idx_sub_tier ON substances(tier);

CREATE VIRTUAL TABLE IF NOT EXISTS substances_fts USING fts5(
  name_zh,
  name_en,
  aliases_json,
  cas,
  formula,
  content='substances',
  content_rowid='rowid',
  tokenize='unicode61'
);

CREATE TRIGGER IF NOT EXISTS substances_ai AFTER INSERT ON substances BEGIN
  INSERT INTO substances_fts(rowid, name_zh, name_en, aliases_json, cas, formula)
  VALUES (new.rowid, new.name_zh, new.name_en, new.aliases_json, new.cas, new.formula);
END;
