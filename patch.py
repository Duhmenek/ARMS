with open('server/db.js', 'r') as f:
    content = f.read()

old = 'received_by: "TEXT NOT NULL DEFAULT \"\"",\n  storage_location_id:'
new = 'received_by: "TEXT NOT NULL DEFAULT \"\"",\n  item_rows: "TEXT NOT NULL DEFAULT \'[]\'",\n  storage_location_id:'
content = content.replace(old, new)

with open('server/db.js', 'w') as f:
    f.write(content)
print('Done:', 'item_rows' in content)
