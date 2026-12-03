package vin.lemon.android;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public final class UpdaterCompatibilityTest {
    @Test public void olderCoexistInstallCanAcceptTheSameSigningKey() {
        assertTrue(Updater.isCompatibleArchive(
                "vin.lemon.android.plus", 5040900, new String[]{"historical-debug-key"},
                "vin.lemon.android.plus", 5041000, new String[]{"historical-debug-key"}));
    }

    @Test public void differentIdentitiesOrNonstrictVersionAreRejected() {
        String plus = "vin.lemon.android.plus";
        String[] release = {"release-key"};
        assertFalse(Updater.isCompatibleArchive(plus, 5040900, release,
                plus + ".ci", 5041000, release));
        assertFalse(Updater.isCompatibleArchive(plus, 5040900, release,
                plus, 5040900, release));
        assertFalse(Updater.isCompatibleArchive(plus, 5040900, release,
                plus, 50410, release));
        assertFalse(Updater.isCompatibleArchive(plus, 5040900, release,
                plus, 5041000, new String[]{"other-key"}));
        assertFalse(Updater.isCompatibleArchive(plus, 5040900, release,
                plus, 5041000, new String[0]));
    }

    @Test public void currentSignerSetsMustMatchRegardlessOfOrder() {
        String[] signers = {"key-1", "key-2"};
        assertTrue(Updater.isCompatibleArchive("package", 1, signers,
                "package", 2, new String[]{"key-2", "key-1"}));
        assertFalse(Updater.isCompatibleArchive("package", 1, signers,
                "package", 2, new String[]{"key-2"}));
    }
}
