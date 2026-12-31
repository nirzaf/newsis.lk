import unittest

from android_training_provenance import training_metadata


class TrainingProvenance(unittest.TestCase):
    def test_expected_debug_metadata(self):
        info = "package: name='lk.newsis.sales' versionCode='15' versionName='2.4'\napplication-debuggable"
        signer = "Number of signers: 1\nSigner #1 certificate DN: CN=Android Debug\nSigner #1 certificate SHA-256 digest: " + "a" * 64
        self.assertEqual(training_metadata(info, signer), dict(package="lk.newsis.sales", version_code=15, version_name="2.4", signer_sha256="a" * 64))
        for invalid in (info.replace("lk.newsis.sales", "lk.newsis.sales.live"), info.replace("application-debuggable", ""), info.replace("15", "0"), info.replace("2.4", "../")):
            with self.assertRaises(ValueError):
                training_metadata(invalid, signer)
        for invalid in (signer.replace("1\n", "2\n"), signer.replace("Android Debug", "Live"), signer.replace("a" * 64, "x" * 64)):
            with self.assertRaises(ValueError):
                training_metadata(info, invalid)
