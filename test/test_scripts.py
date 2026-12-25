import os
import pickle
import shutil
import subprocess
import sys

import pandas as pd
import pytest

TEST_DIR = os.path.dirname(os.path.abspath(__file__))
ROOT_DIR = os.path.dirname(TEST_DIR)


def run_script(script, *args):
    env = {**os.environ, "PYTHONPATH": os.path.join(TEST_DIR, "stubs")}
    result = subprocess.run([sys.executable, str(script), *map(str, args)],
                            capture_output=True, encoding="utf-8", env=env)
    assert result.returncode == 0, result.stderr
    return result.stdout.strip()


def parse_receipt(directory):
    receipt = directory / "receipt.pdf"
    shutil.copy(os.path.join(TEST_DIR, "fixtures", "receipt.txt"), receipt)
    return run_script(os.path.join(ROOT_DIR, "parse-coop-recipe-pdf-to-csv.py"), receipt)


def test_coop_receipt_is_parsed_to_csv(tmp_path):
    target = parse_receipt(tmp_path)

    assert target == str(tmp_path / "receipt-02.11.23.csv")
    df = pd.read_csv(target)
    assert list(df["Artikel"]) == ["Bio Milch 1L", "Brot", "Rabatt Superpunkte"]
    assert list(df["Preis"]) == [1.8, 3.5, -1.0]
    assert list(df["Menge"].dropna()) == [2, 1]
    assert list(df["Aktion"].dropna()) == [2.8]
    assert set(df["Filiale"]) == {"Coop Teststadt"}
    assert set(df["Datum"]) == {"02.11.23"}
    assert set(df["Zeit"]) == {"12:34"}
    assert set(df["Total"]) == {5.4}


def test_receipts_are_combined_by_month(tmp_path):
    script = tmp_path / "combine-all-by-month.py"
    shutil.copy(os.path.join(ROOT_DIR, script.name), script)
    migros = tmp_path / "downloads" / "migros"
    coop = tmp_path / "downloads" / "coop"
    migros.mkdir(parents=True)
    coop.mkdir(parents=True)
    (migros / "recipes-0.csv").write_text(
        "Datum;Artikel;Umsatz\n"
        "01.11.2023;Apfel;1.5\n"
        "01.11.2023;Birne;2.5\n"
        "05.12.2023;Apfel;3\n", encoding="utf-8")
    parse_receipt(coop)
    # known owners, as the script asks for the others interactively
    owners = {"Apfel": "Tim", "Birne": "Corina", "Bio Milch 1L": "Beide",
              "Brot": "Tim", "Rabatt Superpunkte": "Beide"}
    with open(tmp_path / "owner_data.pickle", "wb") as f:
        pickle.dump(owners, f)

    run_script(script)

    sheets = pd.read_excel(tmp_path / "belege.xlsx", sheet_name=None)
    assert set(sheets) == {"November 2023", "December 2023"}
    november = sheets["November 2023"]
    assert list(november["Artikel"]) == [
        "Apfel", "Birne", "Bio Milch 1L", "Brot", "Rabatt Superpunkte"]
    assert list(november["Type"]) == ["Migros"] * 2 + ["Coop"] * 3
    assert list(november["Besitzend"]) == [owners[a] for a in november["Artikel"]]
    assert list(november["Total"]) == pytest.approx([4, 4, 5.4, 5.4, 5.4])
    assert list(sheets["December 2023"]["Total"]) == [3]
