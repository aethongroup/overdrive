#!/bin/bash
# The deb's post-install script. Electron-builder renders ${executable} and ${sanitizedProductName} into it.
#
# It exists because of what the generated script does about chrome-sandbox. Newer electron-builder decides
# that mode by testing unprivileged user namespaces:
#
#   if ! { [[ -L /proc/self/ns/user ]] && unshare --user true; }; then chmod 4755 ...; else chmod 0755 ...; fi
#
# During the install that runs as root, where the test always passes, so the package always takes 0755 -
# and the ordinary user's Electron then refuses to start with "The SUID sandbox helper binary was found,
# but is not configured correctly". Measured inside the published packages: EON 1.12.23, PRISM 1.0.127,
# Nur 0.1.7 and FORGE all carried /opt/<PRODUCT>/chrome-sandbox at 0755, and none of them started on a
# current Ubuntu. LUCID started because its package had the mode right.
#
# Two things this script does differently from the template it replaces:
#   * chrome-sandbox is set to 4755 unconditionally. Setuid works whether or not the kernel offers user
#     namespaces; the namespace sandbox is what Electron prefers, and it does not need the bit cleared.
#   * it walks /opt/*/chrome-sandbox instead of one product directory. The directory name is the one thing
#     a hardcoded script gets wrong once per product, and that is how the same defect reached four of them.
# The launcher link and the mime/desktop refreshes are the template's own work, kept as it had them.

if type update-alternatives 2>/dev/null >&1; then
    # Remove previous link if it doesn't use update-alternatives
    if [ -L '/usr/bin/${executable}' -a -e '/usr/bin/${executable}' -a "`readlink '/usr/bin/${executable}'`" != '/etc/alternatives/${executable}' ]; then
        rm -f '/usr/bin/${executable}'
    fi
    update-alternatives --install '/usr/bin/${executable}' '${executable}' '/opt/${sanitizedProductName}/${executable}' 100 || ln -sf '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
else
    ln -sf '/opt/${sanitizedProductName}/${executable}' '/usr/bin/${executable}'
fi

# AETHON-AFTER-INSTALL-V1 - the marker tools/release/deb-sandbox-gate.sh requires, so a package can say
# which after-install script it carries and a gate can tell ours from electron-builder's default. Without it
# the gate refuses a package built from this very script, which is the failure it was written to avoid.
for f in /opt/*/chrome-sandbox; do
    [ -e "$f" ] || continue
    chmod 4755 "$f" || true
done

if hash update-mime-database 2>/dev/null; then
    update-mime-database /usr/share/mime || true
fi

if hash update-desktop-database 2>/dev/null; then
    update-desktop-database /usr/share/applications || true
fi

exit 0
