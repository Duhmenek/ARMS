import os
with open('server/index.js', 'r') as f:
    s = f.read()
s = s.replace('Complete all required fields: \\', 'Complete all required fields: ')
with open('server/index.js', 'w') as f:
    f.write(s)
print('Fixed')
