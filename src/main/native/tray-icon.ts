import { nativeImage, type NativeImage } from 'electron'

/**
 * The menu bar icon: the app icon's rounded square with its note and links cut out (the mark's flat drawing, build/icon-mark), 16pt
 * on an 18pt canvas, at 1x and 2x. The links are cut at 60%, so they read lighter than the note, as in the icon.
 * Black on clear and marked as a template, so macOS tints it for a light or dark menu bar.
 * Kept in the code so it ships with the app without a resources entry of its own.
 */
const ICON_1X = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABIAAAASCAYAAABWzo5XAAABU0lEQVR4AZySPUoEQRBGG1dBWNAbGBqZm5mJiQbeQEE0MFGMTQwF0UBERdATiKCRqYkHMDL1BAYLgi743mgttT/BzA71dXV/U/3o6pmJ0v+0WM7UlLWU/kUGbWD9oM+astY9lJcSII3byqk/vFO6gOZRBfKITSHufWQQtk1ueaI2k6bxxAYhnuaAeVsQeSgecC7QCxoMIZ5GX4i5aq2a/A8f5BW0jnbREtpHERmyFqZ58ERHmM8oxxmLY3SC4iRCVln3IoO+cW/QqLjE9E5IVQjcYRb6yiD88SODpsBsoVHhnWXf1q4wQtMZhF8OGZZRjj0W3o+bBLAstpZbHfpqc1R52ffkc/SKTlGEFxww4eEPgeKFrfj5F8NIWZg/olYPZmsdnYbyRxRme8I6grpANlHTsEVh12zsCiKXu1JKU5iQN/Z5qr47EjbJi9mastY9lJfyCwAA///WqwnQAAAABklEQVQDAK2dP7fxc40GAAAAAElFTkSuQmCC'
const ICON_2X = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACQAAAAkCAYAAADhAJiYAAAC/ElEQVR4AcyYy6tNURzH971hYsDIOynxB1AeE4WJPAaGXiNipJQMlIEJM4kRKROvjAwIA8RIFOailGdmBooIn8++rXP32mftdc69nb1z+333ev327/fpt9d+3DNe/Gd/OaAxWBehVWjNiGQsYxqbkP2WAtJ5D65/0Ef0Aj0bkYxlTGObw1yEnrQ60GyWnqKrqG0zx02SzEI9qwJJ+5CVtagLu0OSB2grMjdNUVSBdjPTJcxt8mnzOCxHpQWgMUaWkKZ1szIBJiTbREeGXoUWMtGFpWDMe5RDyRAqtICJLqxemZUkFca2ZAhAM1ho26xOPccOJoShKUqGAOREmxKmXp0qTC/3sEBfOeMy2os2om3oBHqDBlkTzPbUicMAXeLEpWg/uoYeo7voFFqBDqJvKGUpGP2SMC4MAjqHkwl/0jaZwLtY/IWq1gTjJq76Rf0c0Cs8j6Bh7B5OJ5H2msMZVN8zTBXChE3suE85oPN93vmJ0yzvQ8IIRTeygTB654Bu6TBFfcj4C3qI9Sa9Y633pLZflXdV00at+tX70zknipGrUOTY1aAJyDfwnGlATOecKE0TkE47PUxRSzL+buqLrDdpGWuNe8i1wx6moOP4XkG+Emj6zE2duvsix1yF/CA/G3k3D7awFJ5DPoWtQgpsIFQOiByFD8YLRVHMRE12gIUbKPo2ZixYCir1wMR9wsYnmuzR58Z7PHxF+Jm7gb4V8RL5D4Hzc5lLWQrKy+ZrJeWf3UPVE+YzsBK+XJ/Q91Xhk3kd/UGWgrJKSahhKjQo4TDrQtXfYUJZrej8APQ7mm1n4G1fjyxUmCsZAtCXMJtoRzlVh7JC4c4rGQLQ51FmzcTystXvvABVMgSgvwTx85SmdXM/1aEekVWG6C67zqQ/KtC0blUovyzehoyhQo4l3EynSygv4X1ympumiCrkxHcO61EXl88cx8j1A/WsWqEwKa0PQNcWM7ka+SPEKGQsYxrbHOYi/KS5MDmKezp/Yuolej4iGcuYxiZkv/0DAAD//9iE060AAAAGSURBVAMAssihSSa5XhsAAAAASUVORK5CYII='

export function trayIcon(): NativeImage {
  const image = nativeImage.createFromDataURL(ICON_1X)
  image.addRepresentation({ scaleFactor: 2, dataURL: ICON_2X })
  image.setTemplateImage(true)
  return image
}
