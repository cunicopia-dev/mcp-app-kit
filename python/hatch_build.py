"""Bring files from the repository root into the Python package at build time.

bridge/ holds the one copy of the bridge script and base stylesheet, which the npm package
ships too; they go into the package as mcp_app_kit/assets. LICENSE and NOTICE come from the
repository root as well. Building from a checkout reads them from the parent directory;
building a wheel from the sdist finds them already in place.
"""

from pathlib import Path

from hatchling.builders.hooks.plugin.interface import BuildHookInterface

ASSETS = ("bridge.js", "base.css", "view-shell.js")
LEGAL = ("LICENSE", "NOTICE")


class RepoFiles(BuildHookInterface):
    def initialize(self, version, build_data):
        root = Path(self.root)
        repo = root.parent
        if self.target_name == "wheel" and version == "editable":
            return  # an editable install reads ../bridge directly
        if all((repo / "bridge" / f).is_file() for f in ASSETS):
            for f in ASSETS:
                build_data["force_include"][str(repo / "bridge" / f)] = f"mcp_app_kit/assets/{f}"
        elif not all((root / "mcp_app_kit" / "assets" / f).is_file() for f in ASSETS):
            raise FileNotFoundError(f"mcp-app-kit: {', '.join(ASSETS)} not found in {repo / 'bridge'} or mcp_app_kit/assets")
        for f in LEGAL:
            if (root / f).is_file() or not (repo / f).is_file():
                continue  # in the sdist they are already at the root, where hatchling finds them
            if self.target_name == "wheel":
                build_data["extra_metadata"][str(repo / f)] = f"licenses/{f}"
            else:
                build_data["force_include"][str(repo / f)] = f
