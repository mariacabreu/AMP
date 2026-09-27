import ast, os
files = ['setup_supabase.py','app.py','run.py','app/__init__.py','app/config/config.py','app/models/models.py']
for f in files:
    try:
        with open(f, encoding='utf-8') as fp:
            ast.parse(fp.read())
        print(f'OK {f}')
    except Exception as e:
        print(f'ERRO {f}: {e}')
