const { withMainActivity } = require('@expo/config-plugins');

const MARKER = 'DudManga widget links';

const FORGET_OLD_LINK = `    // ${MARKER}: Android recreates a closed app with the intent it was first opened with.
    // Forget its link, or opening the app from its icon leads to the title tapped last time.
    if (savedInstanceState != null || (intent.flags and Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) {
      intent.data = null
    }
`;

const KEEP_NEW_LINK = `
  // Keeps a link that arrives before the JavaScript side listens, for Linking.getInitialURL().
  override fun onNewIntent(intent: Intent) {
    setIntent(intent)
    super.onNewIntent(intent)
  }
`;

/** Makes a tap on the home screen widget open its title once, whatever state the app is in. */
module.exports = function withAndroidWidgetLinks(config) {
  return withMainActivity(config, (mod) => {
    const contents = mod.modResults.contents.replace(/\r\n/g, '\n');
    if (contents.includes(MARKER)) return mod;
    const onCreate = /( {2}override fun onCreate\(savedInstanceState: Bundle\?\) \{\n)([\s\S]*?\n {2}\}\n)/;
    const imports = 'import android.os.Bundle\n';
    if (!onCreate.test(contents) || !contents.includes(imports)) {
      throw new Error('MainActivity.onCreate not found: widget links would not work');
    }
    mod.modResults.contents = contents
      .replace(imports, `import android.content.Intent\n${imports}`)
      .replace(onCreate, (_, start, body) => start + FORGET_OLD_LINK + body + KEEP_NEW_LINK);
    return mod;
  });
};
