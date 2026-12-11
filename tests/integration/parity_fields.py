#!/usr/bin/env python3
"""Feeds src/features/survey/parity-cases.json through the database's private.validate_properties and checks the
verdicts against the table (the same table fields.test.ts checks the TypeScript validator with).

Needs the stub + all migrations applied (see resetdb.sh). Paths are sandbox-specific like the other scripts here."""
import json, subprocess, sys

ROOT = "/home/claude/qtag"
DB = "qtag_test"
cases = json.load(open(f"{ROOT}/src/features/survey/parity-cases.json"))

def lit(v):  # a dollar-quoted jsonb literal
    return "$j$" + json.dumps(v) + "$j$::jsonb"

sql = ["begin;",
       "insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000f1', 'parity@example.com');",
       "select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f1', true);",
       "create temp table parity_out (i int, verdict text);",
       "do $do$ declare p uuid := public.create_project('Parity'); begin"]
for i, c in enumerate(cases):
    opts = lit(c.get("options", []))
    req = "true" if c.get("required") else "false"
    sql.append(f"""
  begin
    insert into public.custom_fields (project_id, name, field_key, field_type, options, required)
      values (p, 'f', 'f', '{c["type"]}', {opts}, {req});
    perform private.validate_properties(p, null, jsonb_build_object('f', {lit(c["value"])}), true);
    insert into parity_out values ({i}, 'ok');
  exception when others then
    insert into parity_out values ({i}, 'err:' || sqlerrm);
  end;
  delete from public.custom_fields where project_id = p;""")
sql.append("end $do$;\nselect i || '|' || verdict from parity_out order by i;\nrollback;")

r = subprocess.run(["su", "postgres", "-c", f"psql -qAt -v ON_ERROR_STOP=1 {DB}"], input="\n".join(sql), capture_output=True, text=True)
if r.returncode != 0:
    print(r.stderr); sys.exit(2)
verdicts = dict(line.split("|", 1) for line in r.stdout.splitlines() if "|" in line)
bad = 0
for i, c in enumerate(cases):
    v = verdicts.get(str(i))
    db_valid = v == "ok"
    if v is None or db_valid != c["valid"]:
        bad += 1
        print(f"MISMATCH case {i}: {c['type']} {json.dumps(c['value'])[:60]} required={c.get('required', False)} expected valid={c['valid']} database said {v}")
print(f"{len(cases) - bad}/{len(cases)} cases agree between the table, the TypeScript validator and the database")
sys.exit(1 if bad else 0)
