# flask-web-auth

Flask session + HTTP Basic Auth decorators and a shared Jinja base layout.

```python
from flask import Flask, render_template
from flask_web_auth import init_auth, require_auth

app = Flask(__name__)
init_auth(app)

@app.route("/")
@require_auth()
def index():
    return render_template("index.html")
```
