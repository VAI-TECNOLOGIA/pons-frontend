import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  // Bundle nativo REAL do app publicado = br.com.grupopons.vai (App Store + Xcode +
  // registro iOS no Firebase pons-75376). Precisa ser exatamente este, senão o APNs
  // rejeita a entrega do push (topic errado). NÃO alterar sem re-registrar no Firebase.
  appId: 'br.com.grupopons.vai',
  appName: 'Grupo Pons',
  webDir: 'dist',
  server: {
    // SERVER MODE: o app carrega a prod ao vivo (app.grupopons.com.br). Cada deploy
    // na Vercel reflete no app automaticamente — sem precisar subir pacote novo na loja.
    // A Academia Pons vai pela prod e aparece só no app via gate isNativeApp().
    url: 'https://app.grupopons.com.br',
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
  },
  ios: {
    // Só os plugins que o iPhone usa. Ficam de fora local-notifications e
    // capacitor-native-settings: a tela só os chama no Android, e o segundo abre
    // telas de Ajustes por endereço privado (App-Prefs), motivo de reprovação na Apple.
    includePlugins: [
      '@capacitor/app',
      '@capacitor/network',
      '@capacitor/preferences',
      '@capacitor/push-notifications',
      '@capacitor/splash-screen',
      '@capacitor/status-bar',
    ],
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 2000,
      launchAutoHide: true,
      backgroundColor: '#000000',
      androidSplashResourceName: 'splash',
      androidScaleType: 'CENTER_CROP',
      showSpinner: false,
      splashFullScreen: true,
      splashImmersive: true,
    },
    StatusBar: {
      backgroundColor: '#000000',
      style: 'DARK',
      overlaysWebView: false,
    },
    PushNotifications: {
      presentationOptions: ['badge', 'sound', 'alert'],
    },
  },
};

export default config;
