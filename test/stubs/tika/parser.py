def from_file(file):
    """The "PDFs" of the tests are plain text files with the text tika would extract."""
    with open(file, encoding="utf-8") as f:
        return {"content": f.read()}
