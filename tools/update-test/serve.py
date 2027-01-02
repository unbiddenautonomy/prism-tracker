"""Serves a built copy of the site with the pretend sheet, for tools/update-test/run.sh."""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import dev_server  # noqa: E402

site, data, port = sys.argv[1], sys.argv[2], sys.argv[3]
dev_server.APP_DIR = site
dev_server.DATA_DIR = data
dev_server.DB_PATH = os.path.join(data, "mock-sheet.json")
# The website's config has no recipes; the pretend sheet hands out this copy of the sample ones.
dev_server.MOCK_CONFIG_PATH = os.path.join(data, "mock-config.json")
sys.argv = ["dev_server.py", "--port", port]
dev_server.main()
