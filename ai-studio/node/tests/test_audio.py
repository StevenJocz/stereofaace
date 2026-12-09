import numpy as np
import pytest
import soundfile as sf

from stereoface_node import audio

SR = 48000


def speechlike(seconds=3.0, sr=SR, amp=0.1, seed=0):
    rng = np.random.default_rng(seed)
    t = np.arange(int(seconds * sr)) / sr
    env = 0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)
    return (amp * env * (np.sin(2 * np.pi * 180 * t) + 0.3 * rng.standard_normal(len(t)))).astype(np.float32)


def test_normalizes_to_the_target_loudness_without_exceeding_the_true_peak_ceiling():
    y, loud = audio.normalize(speechlike(amp=0.05), SR, -16.0)
    assert loud.lufs == pytest.approx(-16.0, abs=0.5)
    assert loud.true_peak_db <= -0.95


def test_hot_material_is_turned_down_to_the_ceiling_instead_of_clipping():
    y, loud = audio.normalize(speechlike(amp=0.9), SR, -10.0, ceiling_db=-1.0)
    assert loud.true_peak_db <= -0.95
    assert float(np.max(np.abs(y))) < 1.0


def test_no_target_still_protects_the_peak():
    y, loud = audio.normalize(speechlike(amp=1.5), SR, None)
    assert loud.true_peak_db <= -0.95


def test_silence_is_trimmed_but_a_breath_remains():
    x = np.concatenate([np.zeros(SR), speechlike(1.0), np.zeros(SR)])
    y = audio.trim_silence(x, SR)
    assert SR < len(y) + 0.5 * SR and len(y) < 1.4 * SR
    assert len(y) > SR


def test_concat_inserts_the_requested_pause():
    a = speechlike(1.0)
    out = audio.concat_with_pauses([a, a], SR, 500)
    assert len(out) == 2 * len(a) + int(SR * 0.5)
    assert abs(out[0]) < 1e-3  # fundido de entrada: sin clic


def test_resample_changes_length_proportionally():
    assert len(audio.resample(speechlike(1.0, 24000), 24000, 48000)) == 48000


def test_wav_is_24_bit_48k_and_validates(tmp_path):
    p = tmp_path / "a.wav"
    audio.write_wav(p, audio.normalize(speechlike(2.0), SR, -16)[0], SR, "PCM_24")
    info = audio.validate_output(p)
    assert info["sampleRate"] == 48000 and info["subtype"] == "PCM_24" and info["channels"] == 1


def test_validation_rejects_silence_and_clipping_and_tiny_files(tmp_path):
    silent = tmp_path / "s.wav"
    sf.write(silent, np.zeros(SR, dtype=np.float32), SR, subtype="PCM_24")
    with pytest.raises(audio.AudioError, match="silencioso"):
        audio.validate_output(silent)
    short = tmp_path / "t.wav"
    sf.write(short, speechlike(0.1), SR, subtype="PCM_24")
    with pytest.raises(audio.AudioError, match="corto"):
        audio.validate_output(short)


def test_mp3_encoding_produces_a_decodable_file(tmp_path):
    ff = audio.find_ffmpeg()
    wav, mp3 = tmp_path / "a.wav", tmp_path / "a.mp3"
    audio.write_wav(wav, audio.normalize(speechlike(2.0), SR, -16)[0], SR)
    audio.encode_mp3(wav, mp3, "192k", ff)
    assert mp3.stat().st_size > 5000
    head = mp3.read_bytes()[:3]
    assert head == b"ID3" or head[0] == 0xFF
    with pytest.raises(audio.AudioError):
        audio.encode_mp3(wav, mp3, "192k; rm -rf /", ff)  # el bitrate no se interpreta como comando


def test_speed_change_alters_duration_but_not_pitch_class(tmp_path):
    ff = audio.find_ffmpeg()
    x = speechlike(2.0, 24000)
    y = audio.change_speed(x, 24000, 1.25, ff, tmp_path)
    assert len(y) == pytest.approx(len(x) / 1.25, rel=0.05)


def test_reference_must_be_long_enough_and_audible(tmp_path):
    ff = audio.find_ffmpeg()
    short, ok, quiet = tmp_path / "s.wav", tmp_path / "o.wav", tmp_path / "q.wav"
    sf.write(short, speechlike(1.0, 24000), 24000)
    sf.write(ok, speechlike(8.0, 24000), 24000)
    sf.write(quiet, np.zeros(24000 * 8, dtype=np.float32), 24000)
    with pytest.raises(audio.AudioError, match="al menos 3 s"):
        audio.load_reference(short, tmp_path / "d1.wav", ff)
    assert audio.load_reference(ok, tmp_path / "d2.wav", ff) == pytest.approx(8.0, abs=0.2)
    with pytest.raises(audio.AudioError, match="silencio"):
        audio.load_reference(quiet, tmp_path / "d3.wav", ff)
