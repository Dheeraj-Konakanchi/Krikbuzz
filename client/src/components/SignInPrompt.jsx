import { Link, useLocation } from 'react-router-dom';

export default function SignInPrompt({ children }) {
  const { pathname } = useLocation();
  return <p className="prompt"><Link to="/login" state={{ from: pathname }}>Log in</Link> or <Link to="/signup" state={{ from: pathname }}>create an account</Link> {children}</p>;
}
