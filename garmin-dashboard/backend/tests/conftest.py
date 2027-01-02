import os
import tempfile

# app.main legt beim Import eine Datenbank an; Tests sollen die echte nicht berühren.
os.environ["DATA_DIR"] = tempfile.mkdtemp()
os.environ["DEMO_MODE"] = "true"
os.environ["GARMIN_PERSONAL_API_KEY"] = ""
os.environ["APP_PASSWORD"] = ""
