from stereoface_node.text import split_sentences


def test_splits_the_acceptance_script_into_three_sentences():
    s = split_sentences("Siente la frecuencia. Vive la música. ¡Esto es StereoFace Radio!")
    assert s == ["Siente la frecuencia.", "Vive la música.", "¡Esto es StereoFace Radio!"]


def test_long_sentences_are_broken_at_commas_and_never_exceed_the_limit():
    text = ", ".join(["palabra"] * 80) + "."
    parts = split_sentences(text, max_chars=100)
    assert len(parts) > 1
    assert all(len(p) <= 100 for p in parts)
    assert " ".join(parts).replace(" ,", ",").count("palabra") == 80


def test_tiny_fragments_are_merged_with_their_neighbour():
    assert split_sentences("Hola. Sí. Vamos a empezar con el programa de hoy.") == ["Hola. Sí. Vamos a empezar con el programa de hoy."]


def test_blank_text_yields_nothing():
    assert split_sentences("  \n \r\n ") == []
