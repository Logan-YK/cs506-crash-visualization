# CS 506 Crash Analysis

This repository publishes the interactive companion to [What Makes Automated-Vehicle Crashes Severe?](https://github.com/Justin0136/CS506-Project).

The site opens with the final ADS injury ensemble and its reported holdout results. The feature catalog includes all 34 exported configurations. The threshold view uses the published confusion matrices for the final ensemble and score distributions for experiments with exported predictions.

## Site contents

- **index.html and assets/** contain the static website.
- **data/results.json** contains the chart-ready results, exact feature lists, observed crash summaries, and model-score bins.
- **tooling/export_data.py** rebuilds the JSON from the team's frozen result CSVs. It checks each threshold curve against the published confusion counts.

To refresh the data from a local checkout of the team repository, run this from the website repository with Python 3.10 or later.

    python tooling/export_data.py path/to/team-repository

To view the local site, serve the repository root and open the printed local address.

    python -m http.server 8000

GitHub Pages serves the root of the default branch.
